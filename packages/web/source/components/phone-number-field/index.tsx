import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Input } from '../../ui/input.js'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js'

const messages = {
  'zh-CN': { country_code: '国家/地区码', placeholder: '138 0000 0000' },
  'en-US': { country_code: 'Country / region code', placeholder: '138 0000 0000' },
}

export const PHONE_COUNTRY_CODES = [
  { code: '+86', label: '中国' },
  { code: '+852', label: '中国香港' },
  { code: '+853', label: '中国澳门' },
  { code: '+886', label: '中国台湾' },
  { code: '+1', label: '美国 / 加拿大' },
  { code: '+81', label: '日本' },
  { code: '+82', label: '韩国' },
  { code: '+65', label: '新加坡' },
  { code: '+44', label: '英国' },
  { code: '+49', label: '德国' },
  { code: '+33', label: '法国' },
  { code: '+61', label: '澳大利亚' },
] as const

export const DEFAULT_PHONE_COUNTRY_CODE = '+86'

/** 去掉空格、括号和连字符；服务端只接受纯数字的本地号码 */
export function normalizeNationalNumber(value: string): string {
  return value.replace(/[\s()-]/g, '')
}

/**
 * 兼容改造前的数据：「+86 138 0000 0000」还没有独立 countryCode 字段。
 * 这里只做读取层拆解，写回时由表单统一标准化。
 */
export function splitLegacyPhone(value: string): { countryCode: string; nationalNumber: string } {
  const matched = /^(\+\d{1,4})\s*(.*)$/.exec(value.trim())
  if (!matched) return { countryCode: DEFAULT_PHONE_COUNTRY_CODE, nationalNumber: normalizeNationalNumber(value) }
  return {
    countryCode: matched[1] ?? DEFAULT_PHONE_COUNTRY_CODE,
    nationalNumber: normalizeNationalNumber(matched[2] ?? ''),
  }
}

/** 表格与详情里的读法：国家码在前，号码按常见分组展示 */
export function formatPhoneNumber(countryCode: string | null | undefined, value: string): string {
  const { countryCode: resolvedCode, nationalNumber } = countryCode
    ? { countryCode, nationalNumber: normalizeNationalNumber(value) }
    : splitLegacyPhone(value)

  if (resolvedCode === '+86' && nationalNumber.length === 11) {
    return `${resolvedCode} ${nationalNumber.slice(0, 3)} ${nationalNumber.slice(3, 7)} ${nationalNumber.slice(7)}`
  }
  return `${resolvedCode} ${nationalNumber}`
}

export interface PhoneNumberFieldProps {
  readonly countryCode: string
  readonly value: string
  readonly disabled?: boolean
  readonly onCountryCodeChange: (value: string) => void
  readonly onValueChange: (value: string) => void
  readonly countryCodeLabel?: string
  readonly placeholder?: string
  readonly id?: string
}

/** 手机号录入：国家/地区码与本地号码分开存储，避免把 +86 混进号码本体 */
export function PhoneNumberField(props: PhoneNumberFieldProps) {
  const { countryCode, value, disabled, onCountryCodeChange, onValueChange, id = 'phone', countryCodeLabel, placeholder } = props
  const t = useTranslate(messages)

  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-2">
      <Select value={countryCode} onValueChange={onCountryCodeChange} disabled={disabled}>
        <SelectTrigger aria-label={countryCodeLabel ?? t('country_code')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PHONE_COUNTRY_CODES.map(item => (
            <SelectItem key={item.code} value={item.code}>
              {item.label} {item.code}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        id={id}
        inputMode="tel"
        autoComplete="tel-national"
        disabled={disabled}
        value={value}
        placeholder={placeholder ?? t('placeholder')}
        onChange={event => onValueChange(event.target.value)}
      />
    </div>
  )
}
