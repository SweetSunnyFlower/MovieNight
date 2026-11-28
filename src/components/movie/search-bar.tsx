import { useScreenPalette } from '@/hooks/use-theme';
import { Search, X } from 'lucide-react-native';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  autoFocus?: boolean;
}

export function SearchBar({ value, onChangeText, onSubmit, placeholder = '搜索影视...', autoFocus }: SearchBarProps) {
  const palette = useScreenPalette();

  return (
    <View style={[styles.container, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <Search size={19} color={palette.secondaryText} strokeWidth={1.8} />
      <TextInput
        style={[styles.input, { color: palette.text }]}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={palette.secondaryText}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
      />
      {value ? (
        <TouchableOpacity style={styles.clearBtn} onPress={() => onChangeText('')} activeOpacity={0.7}>
          <X size={16} color={palette.secondaryText} strokeWidth={1.8} />
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity style={[styles.searchBtn, { backgroundColor: palette.accent }]} onPress={onSubmit} activeOpacity={0.8}>
        <Text style={[styles.searchText, { color: palette.inverseText }]}>搜索</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 0,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 12,
    paddingRight: 4,
    gap: 6,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: 8,
  },
  clearBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBtn: {
    minHeight: 34,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '800',
  },
});
