import type { CmsSiteInput } from '@/models/site';

export const PREDEFINED_SITES: CmsSiteInput[] = [
  { url: 'https://api.ffzyapi.com', name: '非凡资源API', detail: 'https://api.ffzyapi.com', isDefault: true },
  { url: 'https://ffzy5.tv', name: '非凡影视', detail: 'https://ffzy5.tv', isDefault: true },
  { url: 'https://www.ffzy.tv', name: '非凡资源主站', detail: '', isDefault: true },
  { url: 'https://www.mdzyapi.com', name: '魔都资源', detail: '', isDefault: true },
];

export const RETIRED_SITE_URLS = [
  'https://caiji.dyttzyapi.com',
  'https://dbzy.tv',
  'https://mtzy.me',
  'https://jinyingziyuan.com',
  'https://cj.rycjapi.com',
  'https://bfzyapi.com',
  'https://tyyszy.com',
  'https://zy.xiaomaomi.cc',
  'https://json.heimuer.xyz',
  'https://api.bfzyapi.com',
  'https://caiji.kczyapi.com',
  'https://api.kczyapi.com',
  'https://api.subocaiji.com',
  'https://api.1080zyku.com',
  'https://www.heimuer.tv',
  'https://api.ukuapi.com',
  'https://www.ukuapi.com',
  'https://api.yzzy-api.com',
  'https://zy.yzzy.online',
  'https://api.xinlangapi.com',
  'https://cj.ffzyapi.com',
  'https://cj.lziapi.com',
  'https://www.lziapi.com',
  'https://api.apibdzy.com',
  'https://api.wujinapi.me',
  'https://api.zuidapi.com',
  'https://m3u8.apiyhzy.com',
  'https://jszyapi.com',
  'https://cjhwba.com',
  'https://dbzy.com',
  'https://ikunzyapi.com',
  'https://mozhuazy.com',
  'https://wolongzyw.com',
  'https://tyyszyapi.com',
  'https://360zy.com',
] as const;

export const ADULT_SITES: CmsSiteInput[] = [
  {
    "url": "https://www.ckzy1.com", "name": "CK资源", detail: '', isDefault: true
  },
  {
    "url": "https://api.bwzym3u8.com",
    "name": "百万资源",
    detail: '', isDefault: true
  },
  {
    "url": "https://gayzy.tv",
    "name": "X资源",
    "detail": "https://gayzy.tv",
    isDefault: true
  },
  {
    "url": "https://kbzy1.com",
    "name": "快播资源",
    "detail": "https://kbzy1.com",
    isDefault: true
  },
  {
    "url": "https://api.souavzy.vip",
    "name": "souav资源",
    detail: '', isDefault: true
  },
  {
    "url": "https://155api.com",
    "name": "155资源",
    detail: '', isDefault: true
  },
  {
    "url": "https://apilsbzy1.com",
    "name": "lsb资源",
    detail: '', isDefault: true
  },
  {
    "url": "https://hsckzy.vip",
    "name": "黄色仓库",
    "detail": "https://hsckzy.vip",
    isDefault: true
  },
  {
    "url": "https://yutuzy10.com",
    "name": "玉兔资源",
    detail: '', isDefault: true
  },
  { url: 'https://api.douapi.cc', name: '豆豆资源', detail: '', isDefault: true },
  { url: 'https://slapibf.com', name: 'slapibf', detail: '', isDefault: true },
  { url: 'https://api.huosuapi.cc', name: '火速资源', detail: '', isDefault: true },
  { url: 'https://api.heiapi.cc', name: '百云资源', detail: '', isDefault: true },
  { url: 'https://lsbbf7.com', name: '5dyzy', detail: '', isDefault: true },
]
