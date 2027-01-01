import { useScreenPalette } from '@/hooks/use-theme';
import { Search, X } from 'lucide-react-native';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  rounded?: boolean;
}

export function SearchBar({
  value,
  onChangeText,
  onSubmit,
  placeholder = '搜索影视...',
  autoFocus,
  secondaryActionLabel,
  onSecondaryAction,
  rounded = false,
}: SearchBarProps) {
  const palette = useScreenPalette();

  return (
    <View style={[styles.container, rounded && styles.containerRounded, { backgroundColor: palette.card, borderColor: palette.border }]}>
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
        <TouchableOpacity style={[styles.clearBtn, rounded && styles.clearBtnRounded]} onPress={() => onChangeText('')} activeOpacity={0.7}>
          <X size={16} color={palette.secondaryText} strokeWidth={1.8} />
        </TouchableOpacity>
      ) : null}
      <View style={[styles.actionGroup, rounded && styles.actionGroupRounded, { backgroundColor: palette.accent }]}>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={onSubmit}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel="搜索">
          <Text style={[styles.searchText, { color: palette.inverseText }]}>搜索</Text>
        </TouchableOpacity>
        {secondaryActionLabel && onSecondaryAction ? (
          <>
            <Text style={[styles.actionSlash, { color: palette.inverseText }]}>/</Text>
            <TouchableOpacity
              style={[styles.actionButton, !value.trim() && styles.actionButtonDisabled]}
              onPress={onSecondaryAction}
              disabled={!value.trim()}
              activeOpacity={0.72}
              accessibilityRole="button"
              accessibilityLabel={secondaryActionLabel}>
              <Text style={[styles.searchText, { color: palette.inverseText }]}>{secondaryActionLabel}</Text>
            </TouchableOpacity>
          </>
        ) : null}
      </View>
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
  containerRounded: {
    borderRadius: 21,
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
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnRounded: {
    borderRadius: 15,
  },
  actionGroup: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  actionGroupRounded: {
    borderRadius: 17,
  },
  actionButton: {
    minHeight: 34,
    paddingHorizontal: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonDisabled: { opacity: 0.45 },
  actionSlash: {
    alignSelf: 'center',
    marginHorizontal: 1,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '700',
    opacity: 0.55,
  },
  searchText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '800',
  },
});
