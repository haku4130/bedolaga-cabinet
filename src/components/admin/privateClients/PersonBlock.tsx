import { useTranslation } from 'react-i18next';
import type { PrivateClientPerson } from '@/api/adminPrivateClients';
import { formatShortDate } from '@/utils/format';
import { PersonActivityLine } from './StatusBadges';
import { TrafficChart } from './TrafficChart';

interface PersonBlockProps {
  person: PrivateClientPerson;
  canEdit: boolean;
  onRebind: (personId: number) => void;
  rebinding: boolean;
}

export function PersonBlock({ person, canEdit, onRebind, rebinding }: PersonBlockProps) {
  const { t } = useTranslation();
  const known = person.has_link && person.activity !== null;
  const daily = person.daily ?? [];
  const devices = person.devices ?? [];

  return (
    <section className="min-w-0 space-y-2 rounded-xl bg-dark-800/30 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="min-w-0 break-words text-sm font-semibold text-dark-100">{person.name}</h3>
        <span className="min-w-0 break-words text-sm text-dark-300">{person.contact ?? '—'}</span>
      </div>
      {canEdit && person.panel_username && (
        <div className="flex flex-wrap justify-between gap-x-3 text-sm">
          <span className="min-w-0 break-words text-dark-400">
            {t('admin.privateClients.detail.panelUser')}
          </span>
          <span className="min-w-0 break-words text-right text-dark-100">
            {person.panel_username}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <PersonActivityLine person={person} />
        {canEdit && person.has_link && person.activity === null && (
          <button
            type="button"
            className="btn-secondary"
            disabled={rebinding}
            onClick={() => onRebind(person.id)}
          >
            {t('admin.privateClients.rebind.actionCard')}
          </button>
        )}
      </div>
      {canEdit && person.has_link && person.activity === null && (
        <p className="text-xs text-dark-400">{t('admin.privateClients.rebind.hint')}</p>
      )}

      {known && daily.length > 0 && (
        <div className="min-w-0 space-y-1">
          <h4 className="text-xs font-semibold text-dark-300">
            {t('admin.privateClients.detail.traffic')}
          </h4>
          <TrafficChart daily={daily} />
        </div>
      )}

      {known && (
        <div className="min-w-0 space-y-1">
          <h4 className="text-xs font-semibold text-dark-300">
            {t('admin.privateClients.detail.devices')}
          </h4>
          {devices.length === 0 ? (
            <p className="text-sm text-dark-400">{t('admin.privateClients.detail.noDevices')}</p>
          ) : (
            <>
              <ul className="space-y-1">
                {devices.map((device, index) => (
                  <li
                    key={index}
                    className="flex flex-wrap justify-between gap-x-3 text-sm text-dark-100"
                  >
                    <span className="min-w-0 break-words">
                      {[device.platform, device.model].filter(Boolean).join(' ') ||
                        t('admin.privateClients.detail.unknownDevice')}
                    </span>
                    <span className="text-dark-400">
                      {device.updated_at ? formatShortDate(device.updated_at) : '—'}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-dark-400">
                {t('admin.privateClients.detail.deviceUpdatedHint')}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
