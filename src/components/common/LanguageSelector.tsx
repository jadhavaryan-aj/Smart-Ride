import { Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/form-controls';
import { LANGUAGES, type LanguageCode } from '@/i18n';
import { cn } from '@/utils/cn';

/** Switches the interface language. The choice is remembered on this device. */
export function LanguageSelector({ className, compact }: { className?: string; compact?: boolean }) {
  const { i18n, t } = useTranslation();
  const resolved = (i18n.resolvedLanguage ?? i18n.language ?? 'en').split('-')[0];
  const current: LanguageCode = LANGUAGES.find((language) => language.code === resolved)?.code ?? 'en';

  return (
    <Select value={current} onValueChange={(code) => void i18n.changeLanguage(code)}>
      <SelectTrigger aria-label={t('common.language')} className={cn('h-9 gap-2', compact ? 'w-auto min-w-[7.5rem]' : 'w-44', className)}>
        <Globe className="size-4 shrink-0 text-ink-500" aria-hidden="true" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LANGUAGES.map((language) => (
          <SelectItem key={language.code} value={language.code} lang={language.code}>
            {language.native}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
