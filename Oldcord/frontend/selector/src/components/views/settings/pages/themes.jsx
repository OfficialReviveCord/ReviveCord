import Button from '@oldcord/frontend-shared/components/button';
import InfoCard from '@oldcord/frontend-shared/components/infoCard';
import { Text } from '@oldcord/frontend-shared/components/textComponent';

import { useOldplugerPlugins } from '../../../../hooks/oldplungerPluginsHandler';
import cookieManager from '../../../../lib/cookieManager';

const clientThemes = [
  { year: '2015', build: 'june_12_2015' },
  { year: '2016', build: 'december_22_2016' },
  { year: '2017', build: 'october_5_2017' },
  { year: '2018', build: 'february_25_2018' },
];

export default function Themes() {
  const { plugins: availablePlugins } = useOldplugerPlugins();
  const currentBuild = cookieManager.get('release_date') ?? 'june_12_2015';
  const currentYear = currentBuild.split('_').pop();

  function selectTheme(build) {
    cookieManager.set('release_date', build, { expires: 365 });
    cookieManager.syncPluginCookies(build, availablePlugins);
    window.location.reload();
  }

  return (
    <>
      <Text variant='h2'>Client Themes</Text>
      <InfoCard title='Choose a classic Discord era'>
        Select a year to use that year&apos;s client layout when you launch ReviveCord. The page
        reloads to apply the selected client.
      </InfoCard>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: '12px',
        }}
      >
        {clientThemes.map(({ year, build }) => {
          const selected = currentYear === year;
          return (
            <Button
              key={year}
              style={{ width: '100%' }}
              disabled={selected}
              aria-pressed={selected}
              onClick={() => selectTheme(build)}
            >
              {year} {selected ? '(Selected)' : ''}
            </Button>
          );
        })}
      </div>
    </>
  );
}
