import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CROWDSEC_BAN_DURATIONS, type CrowdsecBanDuration, type CrowdsecFailureMode, type CrowdsecTestResult, type UpdateCrowdsecRequest } from '@queueup/shared';
import { adminApi } from '../api/admin';
import { useUi } from '../context/UiContext';
import { Banner, Btn, Collapsible, Group, Segmented, Toggle, inputField } from '../ui/primitives';
import { st } from '../ui/st';
import { useT, type MessageKey } from '../i18n';

const SETTINGS_KEY = ['admin', 'crowdsec'] as const;
const BANS_KEY = ['admin', 'crowdsec', 'decisions'] as const;
const ROW = 'display:flex;align-items:center;gap:12px;padding:12px 14px;background:var(--surf)';
const COLUMN = 'display:flex;flex-direction:column;gap:8px;padding:12px 14px;background:var(--surf)';
const TITLE = 'font:600 14.5px var(--font-ui)';
const HINT = 'font:400 12.5px/1.4 var(--font-ui);color:var(--muted)';

/** Administrator page, CrowdSec (Super administrators only): its own section, opened from its own row. Blocks visitors an
 * existing CrowdSec has banned, reports addresses that keep failing, and lists, adds and removes bans. */
export function AdminCrowdsec() {
  const t = useT();
  return (
    <Collapsible title={t('pages.crowdsec.title')}>
      <CrowdsecBody />
    </Collapsible>
  );
}

function CrowdsecBody() {
  const t = useT();
  const ui = useUi();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: adminApi.crowdsec });
  const s = settings.data;
  const [form, setForm] = useState<{ lapiUrl?: string; machineId?: string; key: string; machinePassword: string }>({ key: '', machinePassword: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [tested, setTested] = useState<CrowdsecTestResult | null>(null);
  const fail = (e: unknown) => ui.showError(e instanceof Error ? e.message : t('pages.crowdsec.loadFailed'));

  async function save(body: UpdateCrowdsecRequest, what: string) {
    setBusy(what);
    try {
      queryClient.setQueryData(SETTINGS_KEY, await adminApi.saveCrowdsec(body));
      void queryClient.invalidateQueries({ queryKey: BANS_KEY });
      ui.notify(t('pages.admin.saved'));
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function saveConnection() {
    const ok = await save({ lapiUrl: form.lapiUrl ?? s?.lapiUrl, machineId: form.machineId ?? s?.machineId, key: form.key, machinePassword: form.machinePassword }, 'connection');
    if (ok) setForm({ key: '', machinePassword: '' });
  }

  async function runTest() {
    setBusy('test');
    setTested(null);
    try {
      setTested(await adminApi.testCrowdsec());
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  if (!s) return <span style={st(HINT)}>{settings.isError ? t('pages.crowdsec.loadFailed') : '…'}</span>;
  const input = (value: string, onChange: (v: string) => void, label: string, secret = false) => (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      placeholder={label}
      type={secret ? 'password' : 'text'}
      autoComplete="off"
      spellCheck={false}
      style={st(inputField, { width: '100%' })}
    />
  );
  const result = (why: string | null, ok: MessageKey) =>
    why !== null && <span style={st(`font:500 12.5px/1.4 var(--font-ui);color:${why ? 'var(--danger)' : 'var(--mint)'}`)}>{why || t(ok)}</span>;

  return (
    <>
      <span style={st('font:400 13px/1.5 var(--font-ui);color:var(--muted)')}>{t('pages.crowdsec.hint')}</span>
      {s.disabledByEnv && <Banner kind="warn">{t('pages.crowdsec.envOff')}</Banner>}

      <Group>
        <div style={st(ROW)}>
          <span style={st('flex:1;min-width:0;display:flex;flex-direction:column;gap:2px')}>
            <span style={st(TITLE)}>{t('pages.crowdsec.enabled')}</span>
            <span style={st(HINT)}>{t('pages.crowdsec.enabledHint')}</span>
          </span>
          <Toggle on={s.enabled} label={t('pages.crowdsec.enabled')} disabled={busy !== null} onChange={(v) => void save({ enabled: v }, 'enabled')} />
        </div>
        <div style={st(ROW)}>
          <span style={st('flex:1;min-width:0;display:flex;flex-direction:column;gap:2px')}>
            <span style={st(TITLE)}>{t('pages.crowdsec.report')}</span>
            <span style={st(HINT)}>{t('pages.crowdsec.reportHint')}</span>
          </span>
          <Toggle on={s.report} label={t('pages.crowdsec.report')} disabled={busy !== null} onChange={(v) => void save({ report: v }, 'report')} />
        </div>
        <div style={st(COLUMN)}>
          <span style={st(TITLE)}>{t('pages.crowdsec.failure')}</span>
          <Segmented<CrowdsecFailureMode>
            options={[
              { value: 'pass', label: t('pages.crowdsec.failure.pass') },
              { value: 'ban', label: t('pages.crowdsec.failure.ban') },
            ]}
            value={s.failure}
            onChange={(v) => void save({ failure: v }, 'failure')}
            columns={2}
          />
          <span style={st(HINT)}>{t('pages.crowdsec.failureHint')}</span>
        </div>
      </Group>

      <Group>
        <div style={st(COLUMN)}>
          <span style={st(TITLE)}>{t('pages.crowdsec.connection')}</span>
          {input(form.lapiUrl ?? s.lapiUrl, (v) => setForm({ ...form, lapiUrl: v }), t('pages.crowdsec.lapiUrl'))}
          {input(form.key, (v) => setForm({ ...form, key: v }), s.hasKey ? t('pages.crowdsec.keySaved') : t('pages.crowdsec.key'), true)}
          {input(form.machineId ?? s.machineId, (v) => setForm({ ...form, machineId: v }), t('pages.crowdsec.machineId'))}
          {input(form.machinePassword, (v) => setForm({ ...form, machinePassword: v }), s.hasMachinePassword ? t('pages.crowdsec.machinePasswordSaved') : t('pages.crowdsec.machinePassword'), true)}
          <div style={st('display:flex;gap:8px;flex-wrap:wrap;align-items:center')}>
            <Btn kind="accent" height={40} padX={16} fontSize={13} disabled={busy !== null} onClick={() => void saveConnection()}>
              {t('pages.crowdsec.save')}
            </Btn>
            <Btn kind="soft" height={40} padX={16} fontSize={13} disabled={busy !== null} onClick={() => void runTest()}>
              {busy === 'test' ? t('pages.crowdsec.testing') : t('pages.crowdsec.test')}
            </Btn>
          </div>
          {tested && (
            <div style={st('display:flex;flex-direction:column;gap:2px')}>
              {result(tested.bouncer, 'pages.crowdsec.bouncerOk')}
              {result(tested.machine, 'pages.crowdsec.machineOk')}
            </div>
          )}
          <span style={st(HINT)}>{t('pages.crowdsec.yourIp', { ip: s.yourIp })}</span>
        </div>
      </Group>

      {s.lapiUrl && s.hasKey && <Bans />}
    </>
  );
}

function Bans() {
  const t = useT();
  const ui = useUi();
  const queryClient = useQueryClient();
  const bans = useQuery({ queryKey: BANS_KEY, queryFn: adminApi.crowdsecDecisions, retry: false });
  const [value, setValue] = useState('');
  const [duration, setDuration] = useState<CrowdsecBanDuration>('24h');
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      ui.notify(done);
      void queryClient.invalidateQueries({ queryKey: BANS_KEY });
      return true;
    } catch (e) {
      ui.showError(e instanceof Error ? e.message : t('pages.crowdsec.loadFailed'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Group>
      <div style={st(COLUMN)}>
        <span style={st(TITLE)}>{t('pages.crowdsec.bans')}</span>
        {bans.isError && <span style={st('font:500 12.5px/1.4 var(--font-ui);color:var(--danger)')}>{bans.error instanceof Error ? bans.error.message : t('pages.crowdsec.loadFailed')}</span>}
        {bans.data && !bans.data.items.length && <span style={st(HINT)}>{t('pages.crowdsec.bansEmpty')}</span>}
        {bans.data?.items.map((d) => (
          <div key={d.id} style={st('display:flex;align-items:center;gap:10px;min-width:0')}>
            <span style={st('flex:1;min-width:0;display:flex;flex-direction:column;gap:1px')}>
              <span style={st('font:600 13.5px var(--font-mono);overflow-wrap:anywhere')}>{d.value}</span>
              <span style={st('font:400 12px var(--font-ui);color:var(--muted);overflow-wrap:anywhere')}>
                {[d.type, d.origin, d.scenario, d.duration].filter(Boolean).join(' · ')}
              </span>
            </span>
            <Btn kind="ghost" height={32} padX={10} fontSize={12.5} style={{ color: 'var(--danger)' }} disabled={busy} ariaLabel={t('pages.crowdsec.unblockAria', { value: d.value })} onClick={() => void run(() => adminApi.removeCrowdsecBan(d.id), t('pages.crowdsec.unblocked'))}>
              {t('pages.crowdsec.unblock')}
            </Btn>
          </div>
        ))}
        {!!bans.data?.community && <span style={st(HINT)}>{t('pages.crowdsec.community', { n: bans.data.community })}</span>}
        <form
          style={st('display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:4px')}
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) void run(() => adminApi.addCrowdsecBan({ value: value.trim(), duration }), t('pages.crowdsec.blocked')).then((ok) => ok && setValue(''));
          }}
        >
          <input value={value} onChange={(e) => setValue(e.target.value)} aria-label={t('pages.crowdsec.address')} placeholder={t('pages.crowdsec.address')} spellCheck={false} style={st(inputField, { flex: '1 1 220px', minWidth: 0 })} />
          <select value={duration} onChange={(e) => setDuration(e.target.value as CrowdsecBanDuration)} aria-label={t('pages.crowdsec.duration')} style={st(inputField, { flex: '0 0 auto' })}>
            {CROWDSEC_BAN_DURATIONS.map((d) => (
              <option key={d} value={d}>
                {t(`pages.crowdsec.duration.${d}` as MessageKey)}
              </option>
            ))}
          </select>
          <Btn kind="accent" height={44} padX={16} fontSize={13} disabled={busy || !value.trim()} type="submit">
            {t('pages.crowdsec.block')}
          </Btn>
        </form>
      </div>
    </Group>
  );
}
