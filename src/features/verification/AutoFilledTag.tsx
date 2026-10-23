import { Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Marks a field whose value came from reading the ID photo, until the member edits it. */
export function AutoFilledTag() {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-saffron-50 px-2 py-0.5 text-xs font-semibold text-saffron-700 ring-1 ring-inset ring-saffron-200">
      <Sparkles className="size-3" aria-hidden="true" />
      {t('verification.autoFilled')}
    </span>
  );
}
