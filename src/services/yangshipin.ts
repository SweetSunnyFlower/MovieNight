import {
  getYangshipinChannel,
  isYangshipinChannelUrl,
  type YangshipinChannel,
} from '@/constants/yangshipin';
import { fetchJsonWithTimeout, isAbortError } from '@/services/http';

const LIVE_INFO_ENDPOINT = 'https://bkliveinfo.ysp.cctv.cn/';
const CKEY_KEY = hexToBytes('59b2f7cf725ef43c34fdd7c123411ed3');
const GUARD_KEY = hexToBytes('110DBEC10C23E7D2E56A1CAD6914EF1B');
const CKEY_MASK = new Uint8Array([
  0x84, 0x2e, 0xed, 0x08, 0xf0, 0x66, 0xe6, 0xea,
  0x48, 0xb4, 0xca, 0xa9, 0x91, 0xed, 0x6f, 0xf3,
]);
const GUARD_MASK = new Uint8Array([0xb3, 0xc9, 0x53, 0xa0, 0x69, 0x13, 0xad, 0x4d]);
// 央视频使用的变体把标准 Base64 的 “+” 映射为 “_”、“/” 映射为 “-”。
const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const DEFAULT_RENEW_INTERVAL_SECONDS = 3600;
const CACHE_RENEW_MARGIN_MS = 5 * 60 * 1000;

type LiveInfoResponse = {
  iretcode?: number;
  errinfo?: string;
  playurl?: string;
  vkey_renew_interval?: number;
  http_header?: Record<string, unknown>;
  backurl_list?: { url?: unknown }[];
};

type RandomWord = () => number;

type ResolverOptions = {
  signal?: AbortSignal;
  force?: boolean;
};

export type ResolvedYangshipinStream = {
  channel: YangshipinChannel;
  url: string;
  headers: Record<string, string>;
  expiresAt: number;
};

type CachedStream = ResolvedYangshipinStream & { refreshAt: number };

const resolvedStreams = new Map<string, CachedStream>();
function hexToBytes(value: string) {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function concatBytes(...chunks: Uint8Array[]) {
  const output = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

function uint16(value: number) {
  return new Uint8Array([(value >>> 8) & 0xff, value & 0xff]);
}

function uint32(value: number) {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function lengthPrefixedString(value: string) {
  // 协议字段均为 ASCII；手写编码避免依赖不同 JS 引擎是否提供 TextEncoder。
  const bytes = Uint8Array.from(value, (character) => character.charCodeAt(0) & 0xff);
  return concatBytes(uint16(bytes.length), bytes);
}

function defaultRandomWord() {
  const value = new Uint32Array(1);
  const runtimeCrypto = globalThis.crypto;
  if (typeof runtimeCrypto?.getRandomValues === 'function') {
    runtimeCrypto.getRandomValues(value);
  } else {
    value[0] = Math.floor(Math.random() * 0x1_0000_0000);
  }
  return value[0];
}

function randomHex(length: number, nextWord: RandomWord) {
  let output = '';
  for (let index = 0; index < length; index += 1) {
    output += (nextWord() % 16).toString(16);
  }
  return output;
}

// 31 位累积签名，等价于逐字节执行 sig = (sig * 131 + byte) mod 2^31。
function calculateSignature(bytes: Uint8Array) {
  let signature = 0;
  for (const byte of bytes) {
    signature = (signature * 131 + byte) % 0x8000_0000;
  }
  return signature;
}

function encodeBase64Url(bytes: Uint8Array) {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += BASE64URL_ALPHABET[first >>> 2];
    output += BASE64URL_ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >>> 4)];
    if (second === undefined) break;
    output += BASE64URL_ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >>> 6)];
    if (third === undefined) break;
    output += BASE64URL_ALPHABET[third & 0x3f];
  }
  return output;
}

function encryptTeaBlock(block: Uint8Array, key: Uint8Array) {
  const blockView = new DataView(block.buffer, block.byteOffset, 8);
  const keyView = new DataView(key.buffer, key.byteOffset, 16);
  let left = blockView.getUint32(0);
  let right = blockView.getUint32(4);
  const key0 = keyView.getUint32(0);
  const key1 = keyView.getUint32(4);
  const key2 = keyView.getUint32(8);
  const key3 = keyView.getUint32(12);
  let sum = 0;

  for (let round = 0; round < 16; round += 1) {
    sum = (sum + 0x9e37_79b9) >>> 0;
    left = (left + ((((right << 4) >>> 0) + key0) ^ (right + sum) ^ (((right >>> 5) >>> 0) + key1))) >>> 0;
    right = (right + ((((left << 4) >>> 0) + key2) ^ (left + sum) ^ (((left >>> 5) >>> 0) + key3))) >>> 0;
  }

  const output = new Uint8Array(8);
  const outputView = new DataView(output.buffer);
  outputView.setUint32(0, left);
  outputView.setUint32(4, right);
  return output;
}

function encryptChain(input: Uint8Array, key: Uint8Array, nextWord: RandomWord) {
  const paddingLength = (8 - ((input.length + 1 + 2 + 7) % 8)) % 8;
  const block = new Uint8Array(8);
  const output: number[] = [];
  let cursor = 0;
  let plainState = new Uint8Array(8);
  let cipherState = new Uint8Array(8);

  block[cursor++] = (nextWord() & 0xf8) | paddingLength;
  for (let index = 0; index < paddingLength; index += 1) {
    block[cursor++] = nextWord() & 0xff;
  }

  const flushBlock = () => {
    for (let index = 0; index < 8; index += 1) {
      block[index] ^= cipherState[index];
    }
    const encrypted = encryptTeaBlock(block, key);
    const nextCipherState = new Uint8Array(8);
    for (let index = 0; index < 8; index += 1) {
      nextCipherState[index] = encrypted[index] ^ plainState[index];
      output.push(nextCipherState[index]);
    }
    plainState = block.slice();
    cipherState = nextCipherState;
    cursor = 0;
  };

  for (let index = 0; index < 2; index += 1) {
    block[cursor++] = nextWord() & 0xff;
    if (cursor === 8) flushBlock();
  }
  for (const byte of input) {
    block[cursor++] = byte;
    if (cursor === 8) flushBlock();
  }
  for (let index = 0; index < 7; index += 1) {
    block[cursor++] = 0;
    if (cursor === 8) flushBlock();
  }
  if (cursor > 0) {
    for (let index = cursor; index < 8; index += 1) block[index] = 0;
    flushBlock();
  }

  return Uint8Array.from(output);
}

function lastFive(value: string) {
  return value.length >= 5 ? value.slice(-5) : '';
}

function createGuardTime(timestamp: number, guid: string, nextWord: RandomWord) {
  const body = concatBytes(
    uint32(timestamp),
    lengthPrefixedString(lastFive(guid)),
    lengthPrefixedString(lastFive('null')),
    lengthPrefixedString(lastFive('null')),
    lengthPrefixedString('-1')
  );
  const plain = concatBytes(uint16(body.length), body);
  const encrypted = concatBytes(
    encryptChain(plain, GUARD_KEY, nextWord),
    uint32(calculateSignature(plain))
  );
  for (let index = 0; index < encrypted.length; index += 1) {
    encrypted[index] ^= GUARD_MASK[index & 7];
  }
  return Array.from(encrypted, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function createClientPacket(channelId: string, timestamp: number, guid: string, guardTime: string) {
  const payload = concatBytes(
    hexToBytes('0000004200000004000004d2'),
    uint32(4330403),
    uint32(0),
    uint32(timestamp),
    lengthPrefixedString('dcgh'),
    lengthPrefixedString('_zj1A5Gh6QYcxWjIUGos2w=='),
    lengthPrefixedString('V8.22.1035.3031'),
    lengthPrefixedString(channelId),
    lengthPrefixedString(guid),
    uint32(1),
    uint32(1),
    lengthPrefixedString('2622783A'),
    lengthPrefixedString('nil'),
    lengthPrefixedString('57eab0c4-2c58-44c6-8ae9-dd2757525dc5'),
    lengthPrefixedString('nil'),
    lengthPrefixedString('v0.1.000'),
    lengthPrefixedString('com.cctv.yangshipin.app.iphone'),
    lengthPrefixedString('4330403'),
    lengthPrefixedString('ex_json_bus'),
    lengthPrefixedString('ex_json_vs'),
    lengthPrefixedString(guardTime)
  );
  const packet = concatBytes(uint16(payload.length), payload);
  const signature = calculateSignature(packet);
  packet.set(uint32(signature), 18);
  return packet;
}

export function generateYangshipinCKey(
  channelId: string,
  timestamp: number,
  nextWord: RandomWord = defaultRandomWord
) {
  const guid = randomHex(32, nextWord);
  const guardTime = createGuardTime(timestamp, guid, nextWord);
  const packet = createClientPacket(channelId, timestamp, guid, guardTime);
  const encrypted = concatBytes(
    encryptChain(packet, CKEY_KEY, nextWord),
    uint32(calculateSignature(packet))
  );
  for (let index = 0; index < encrypted.length; index += 1) {
    encrypted[index] ^= CKEY_MASK[index & 15];
  }
  return { cKey: `--01${encodeBase64Url(encrypted)}`, guid };
}

function createFlowId(nextWord: RandomWord) {
  const shortHex = () => (nextWord() % 0x1_0000).toString(16).padStart(4, '0').toUpperCase();
  return `${shortHex()}${shortHex()}-${shortHex()}-${(0x4000 | (nextWord() % 0x1000)).toString(16)}-${(0x8000 | (nextWord() % 0x4000)).toString(16)}-${shortHex()}${shortHex()}${shortHex()}_4330403`;
}

function buildLiveInfoUrl(channel: YangshipinChannel, timestamp: number, nextWord: RandomWord) {
  const { cKey, guid } = generateYangshipinCKey(channel.cnlid, timestamp, nextWord);
  const params = new URLSearchParams({
    atime: '120',
    livepid: channel.livePid,
    cnlid: channel.cnlid,
    appVer: 'V8.22.1035.3031',
    app_version: '300090',
    caplv: '1',
    cmd: '2',
    defn: channel.definition,
    device: 'iPhone',
    encryptVer: '4.2',
    getpreviewinfo: '0',
    hevclv: '33',
    lang: 'zh-Hans_JP',
    livequeue: '0',
    logintype: '1',
    nettype: '1',
    newnettype: '1',
    newplatform: '4330403',
    platform: '4330403',
    sdtfrom: 'v3021',
    spacode: '23',
    spaudio: '1',
    spdemuxer: '6',
    spdrm: '2',
    spdynamicrange: '7',
    spflv: '1',
    spflvaudio: '1',
    sphdrfps: '60',
    sphttps: '0',
    spvcode: 'MSgzMDoyMTYwLDYwOjIxNjB8MzA6MjE2MCw2MDoyMTYwKTsyKDMwOjIxNjAsNjA6MjE2MHwzMDoyMTYwLDYwOjIxNjAp',
    spvideo: '4',
    stream: '1',
    system: '1',
    sysver: 'ios18.2.1',
    uhd_flag: '4',
    cKey,
    guid,
    fntick: String(timestamp),
    flowid: createFlowId(nextWord),
    playbacktime: '0',
  });
  return `${LIVE_INFO_ENDPOINT}?${params.toString()}`;
}

function formatApiError(info: LiveInfoResponse) {
  if (info.iretcode === 25) return '该频道当前需要登录后观看';
  if (info.iretcode === 8) return info.errinfo || '该频道当前未开播';
  const detail = info.errinfo?.trim();
  if (detail) return `央视频取流失败：${detail}`;
  return info.iretcode == null ? '央视频返回了无效数据' : `央视频取流失败（${info.iretcode}）`;
}

async function requestYangshipinStream(
  channel: YangshipinChannel,
  options: ResolverOptions
): Promise<ResolvedYangshipinStream> {
  const timestamp = Math.floor(Date.now() / 1000);
  const url = buildLiveInfoUrl(channel, timestamp, defaultRandomWord);
  try {
    const info = await fetchJsonWithTimeout<LiveInfoResponse>(
      url,
      { headers: { 'User-Agent': 'qqlive', Accept: 'application/json' }, signal: options.signal },
      12000
    );
    if (info.iretcode !== 0 || typeof info.playurl !== 'string' || !info.playurl) {
      throw new Error(formatApiError(info));
    }
    const interval = Number.isFinite(info.vkey_renew_interval) && Number(info.vkey_renew_interval) > 0
      ? Number(info.vkey_renew_interval)
      : DEFAULT_RENEW_INTERVAL_SECONDS;
    const alternateUrl = info.backurl_list?.find((item) => typeof item.url === 'string' && item.url)
      ?.url as string | undefined;
    // OkHttp 默认请求 gzip，央视频部分边缘节点会拒绝带 gzip 的 Range 分片请求。
    const headers: Record<string, string> = { 'Accept-Encoding': 'identity' };
    if (!alternateUrl) {
      for (const [name, value] of Object.entries(info.http_header ?? {})) {
        if (typeof value === 'string' && value) headers[name] = value;
      }
      headers['User-Agent'] = 'qqlive';
    }
    return {
      channel,
      // 备用节点对 Android Media3 默认请求头更友好；主节点在部分 CDN 会按 UID/UA 拒绝分片。
      url: (alternateUrl ?? info.playurl).replace(/^http:\/\//i, 'https://'),
      headers,
      expiresAt: (timestamp + interval) * 1000,
    };
  } catch (error) {
    if (isAbortError(error)) throw error;
    if (error instanceof Error) throw error;
    throw new Error('央视频取流失败，请稍后重试');
  }
}

export async function resolveYangshipinChannel(
  channelUrl: string,
  options: ResolverOptions = {}
): Promise<ResolvedYangshipinStream> {
  if (!isYangshipinChannelUrl(channelUrl)) {
    throw new Error('不是有效的央视频频道地址');
  }
  const channel = getYangshipinChannel(channelUrl);
  if (!channel) throw new Error('未知的央视频频道');

  const cached = resolvedStreams.get(channel.id);
  if (!options.force && cached && cached.refreshAt > Date.now()) {
    return { channel: cached.channel, url: cached.url, headers: cached.headers, expiresAt: cached.expiresAt };
  }

  const resolved = await requestYangshipinStream(channel, options);
  resolvedStreams.set(channel.id, {
    ...resolved,
    refreshAt: Math.max(Date.now(), resolved.expiresAt - CACHE_RENEW_MARGIN_MS),
  });
  return resolved;
}

export function clearYangshipinResolutionCache() {
  resolvedStreams.clear();
}

export const yangshipinInternals = {
  buildLiveInfoUrl,
  calculateSignature,
  encryptChain,
  encryptTeaBlock,
  encodeBase64Url,
};
