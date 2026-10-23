import { Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSelector } from '@/components/common/LanguageSelector';
import { Segmented } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives';
import { useInstallPrompt } from '@/hooks/useInstallPrompt';
import { TEXT_SIZES, loadTextSize, saveTextSize, type TextSize } from '@/lib/textSize';

/** Language, text size and "install as an app" — the choices that make SmartRide comfortable on this device. */
export function DisplaySettings() {
  const { t } = useTranslation();
  const [size, setSize] = useState<TextSize>(loadTextSize);
  const { canInstall, installed, install } = useInstallPrompt();

  const change = (next: TextSize) => {
    setSize(next);
    saveTextSize(next);
  };

  const labels: Record<TextSize, string> = { default: t('settings.sizeDefault'), large: t('settings.sizeLarge'), xlarge: t('settings.sizeXLarge') };

  return (
    <Card id="display" className="scroll-mt-24">
      <CardHeader>
        <CardTitle as="h2">{t('settings.languageTitle')}</CardTitle>
        <CardDescription>{t('settings.languageDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <LanguageSelector />

        <section aria-labelledby="text-size-heading" className="space-y-2">
          <h3 id="text-size-heading" className="font-display text-sm font-bold">
            {t('settings.textSizeTitle')}
          </h3>
          <p className="text-[13px] text-muted-foreground">{t('settings.textSizeDesc')}</p>
          <Segmented
            ariaLabel={t('settings.textSizeLabel')}
            value={size}
            onChange={change}
            options={(Object.keys(TEXT_SIZES) as TextSize[]).map((key) => ({ value: key, label: labels[key] }))}
          />
        </section>

        <section aria-labelledby="install-heading" className="space-y-2">
          <h3 id="install-heading" className="font-display text-sm font-bold">
            {t('settings.installTitle')}
          </h3>
          <p className="text-[13px] text-muted-foreground">{t('settings.installDesc')}</p>
          {installed ? (
            <p className="text-[13px] font-semibold text-brand-700">{t('settings.installed')}</p>
          ) : canInstall ? (
            <Button type="button" variant="outline" onClick={() => void install()}>
              <Download /> {t('settings.installButton')}
            </Button>
          ) : (
            <p className="text-[13px] text-muted-foreground">{t('settings.installUnavailable')}</p>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
