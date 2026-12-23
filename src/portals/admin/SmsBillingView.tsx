import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  FormField,
  Input,
  Modal,
  PageHeader,
  Select,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiClient, ApiClientError } from '../../services/apiClient.ts';
import { phase6Api } from '../../services/phase6Api.ts';
import { formatGhs } from '../../shared/domainValidation.ts';
import type {
  MonthlySmsBillingRecordDto,
  SmsGatewayStatusDto,
  SmsWalletDto,
} from '../../shared/phase6Types.ts';
import type { SchoolRecordDto } from '../../shared/types.ts';

export function SmsBillingView() {
  const { token, session, bootstrapStatus, openAuthModal, hasPermission } = useAuth();
  const toast = useToast();
  const dbReady = bootstrapStatus?.databaseConfigured === true;
  const canManage = Boolean(token && hasPermission('platform.sms.manage'));

  const [wallets, setWallets] = useState<SmsWalletDto[]>([]);
  const [monthlyRecords, setMonthlyRecords] = useState<MonthlySmsBillingRecordDto[]>([]);
  const [gatewayStatus, setGatewayStatus] = useState<SmsGatewayStatusDto | null>(null);
  const [schools, setSchools] = useState<SchoolRecordDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [schoolId, setSchoolId] = useState('');
  const [credits, setCredits] = useState('');
  const [amountGhs, setAmountGhs] = useState('');
  const [senderId, setSenderId] = useState('');
  const [unitCostGhs, setUnitCostGhs] = useState('0.05');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!token || !canManage) return;
    setLoading(true);
    setError(null);
    try {
      const [w, s, m] = await Promise.all([
        phase6Api.listAllSmsWallets(token),
        apiClient.listSchools(token),
        phase6Api.getPlatformMonthlySmsBilling(token),
      ]);
      setWallets(w);
      setSchools(s);
      setMonthlyRecords(m.data);
      setGatewayStatus(m.gatewayStatus);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load SMS wallets.');
    } finally {
      setLoading(false);
    }
  }, [token, canManage]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTopUp = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setFormErr(null);
    setSaving(true);
    try {
      await phase6Api.topUpSmsWallet(token, {
        schoolId,
        credits: Number(credits),
        amountGhs: Number(amountGhs),
        senderId: senderId || undefined,
        unitCostGhs: unitCostGhs ? Number(unitCostGhs) : undefined,
        reference: reference || undefined,
        notes: notes || undefined,
      });
      setModalOpen(false);
      setSchoolId('');
      setCredits('');
      setAmountGhs('');
      setSenderId('');
      setReference('');
      setNotes('');
      toast.success('SMS credits topped up successfully.');
      await loadData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not top up SMS credits.';
      setFormErr(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (!dbReady || !canManage) {
    return (
      <>
        <PageHeader
          meta="Phase 6 · SMS Billing"
          title="SMS Usage & Credits"
          description="Manage per-school SMS credit wallets, sender IDs, unit pricing in GHS, and manual credit top-ups."
        />
        <Card padded={false}>
          <EmptyState
            title={!dbReady ? 'MySQL connection required' : session ? 'Platform Super Admin access required' : 'Sign in to manage SMS credits'}
            description={
              !dbReady
                ? 'Configure DATABASE_URL in .env and run Prisma migrations to manage SMS wallets and billing logs.'
                : 'Switch to an active Platform Super Admin membership to credit school SMS wallets.'
            }
            action={
              !session || !dbReady ? (
                <Button size="sm" onClick={() => openAuthModal('login')}>
                  {!dbReady ? 'View MySQL setup steps' : 'Sign in'}
                </Button>
              ) : undefined
            }
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        meta="Phase 6 · SMS Billing"
        title="SMS Usage & Credits"
        description="Manage per-school SMS credit wallets, sender IDs, unit pricing in GHS, and top-up records. Live carrier delivery requires a verified provider adapter and server credentials."
        action={
          <Button size="sm" onClick={() => setModalOpen(true)}>
            Top up school credits
          </Button>
        }
      />

      {gatewayStatus && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            gatewayStatus.readiness === 'live_configured'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          <p className="font-medium">
            Arkesel Gateway Status:{' '}
            {gatewayStatus.readiness === 'awaiting_sender_approval'
              ? `Configured — Sender ID "${gatewayStatus.senderId ?? 'EDUVO'}" awaiting approval`
              : gatewayStatus.readiness === 'live_configured'
                ? `Active (Sender ID: ${gatewayStatus.senderId ?? 'EDUVO'})`
                : 'Not configured for live delivery'}
          </p>
          <p className="mt-0.5 text-xs opacity-90">{gatewayStatus.note}</p>
        </div>
      )}

      <Card title="School SMS wallets" padded={false}>
        <DataTable
          columns={[
            {
              key: 'school',
              header: 'School',
              render: (w: SmsWalletDto) => (
                <div>
                  <p className="font-medium text-slate-900">{w.schoolName ?? w.schoolId}</p>
                  <p className="mt-0.5 font-mono text-xs text-slate-500">{w.schoolCode ?? ''}</p>
                </div>
              ),
            },
            {
              key: 'sender',
              header: 'Sender ID',
              render: (w: SmsWalletDto) => (
                <span className="font-mono text-xs text-slate-700">{w.senderId ?? 'Unassigned'}</span>
              ),
            },
            {
              key: 'balance',
              header: 'Credit balance',
              numeric: true,
              render: (w: SmsWalletDto) => w.creditBalance.toLocaleString('en-GH'),
            },
            {
              key: 'unit',
              header: 'Unit cost',
              numeric: true,
              render: (w: SmsWalletDto) => `GHS ${w.unitCostGhs.toFixed(4)}`,
            },
          ]}
          rows={wallets}
          rowKey={(w) => w.id}
          loading={loading}
          error={error}
          onRetry={() => void loadData()}
          emptyTitle="No SMS wallets yet"
          emptyDescription="Top up credits for any onboarded school to initialize its SMS wallet."
        />
      </Card>

      <Card title="Monthly SMS billing records" padded={false}>
        <DataTable
          columns={[
            { key: 'month', header: 'Month', render: (m: MonthlySmsBillingRecordDto) => <span className="font-mono text-xs font-medium text-slate-900">{m.month}</span> },
            {
              key: 'school',
              header: 'School',
              render: (m: MonthlySmsBillingRecordDto) => (
                <span className="text-sm text-slate-900">{m.schoolName ?? m.schoolId}</span>
              ),
            },
            { key: 'batches', header: 'Batches', numeric: true, render: (m: MonthlySmsBillingRecordDto) => String(m.batchCount) },
            { key: 'deliv', header: 'Delivered', numeric: true, render: (m: MonthlySmsBillingRecordDto) => String(m.deliveredCount) },
            { key: 'failed', header: 'Failed', numeric: true, render: (m: MonthlySmsBillingRecordDto) => String(m.failedCount) },
            { key: 'net', header: 'Net credits', numeric: true, render: (m: MonthlySmsBillingRecordDto) => m.netCreditsUsed.toLocaleString('en-GH') },
            { key: 'cost', header: 'Usage cost', numeric: true, render: (m: MonthlySmsBillingRecordDto) => formatGhs(m.totalCostGhs) },
            { key: 'topup', header: 'Top-ups', numeric: true, render: (m: MonthlySmsBillingRecordDto) => formatGhs(m.topUpAmountGhs) },
          ]}
          rows={monthlyRecords}
          rowKey={(m) => `${m.schoolId}-${m.month}`}
          loading={loading}
          error={null}
          emptyTitle="No monthly billing records yet"
          emptyDescription="Monthly SMS usage and GHS top-up summaries appear here once schools transact."
        />
      </Card>

      <Modal
        open={modalOpen}
        title="Top up SMS credits"
        description="Credits are added atomically with an immutable GHS billing ledger entry."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleTopUp} className="space-y-4">
          {formErr && <p role="alert" className="text-sm text-rose-700">{formErr}</p>}
          <FormField id="sms-school" label="School" required>
            <Select id="sms-school" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
              <option value="">Select school</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </Select>
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField id="sms-credits" label="Credits to add" required>
              <Input id="sms-credits" type="number" value={credits} onChange={(e) => setCredits(e.target.value)} placeholder="1000" />
            </FormField>
            <FormField id="sms-amount" label="Amount paid (GHS)" required>
              <Input id="sms-amount" type="number" step="0.01" value={amountGhs} onChange={(e) => setAmountGhs(e.target.value)} placeholder="50.00" />
            </FormField>
            <FormField id="sms-sender" label="Sender ID (optional)">
              <Input id="sms-sender" value={senderId} onChange={(e) => setSenderId(e.target.value.toUpperCase())} placeholder="EDUVOSCHOOL" maxLength={11} />
            </FormField>
            <FormField id="sms-unit" label="Unit cost (GHS)">
              <Input id="sms-unit" type="number" step="0.0001" value={unitCostGhs} onChange={(e) => setUnitCostGhs(e.target.value)} />
            </FormField>
          </div>
          <FormField id="sms-ref" label="Payment reference">
            <Input id="sms-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="MoMo / bank reference" />
          </FormField>
          <FormField id="sms-notes" label="Notes">
            <Input id="sms-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={formatGhs(Number(amountGhs || 0))} />
          </FormField>
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record top-up</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
