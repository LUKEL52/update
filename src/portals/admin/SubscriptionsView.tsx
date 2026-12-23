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
  Tabs,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiClient, ApiClientError } from '../../services/apiClient.ts';
import { domainApi } from '../../services/domainApi.ts';
import type {
  BillingCycle,
  SchoolSubscriptionDto,
  SubscriptionPlanDto,
  SubscriptionStatus,
} from '../../shared/domainTypes.ts';
import { formatGhs } from '../../shared/domainValidation.ts';
import type { SchoolRecordDto } from '../../shared/types.ts';

export function SubscriptionsView() {
  const { token, session, bootstrapStatus, openAuthModal, hasPermission } = useAuth();
  const toast = useToast();
  const dbReady = bootstrapStatus?.databaseConfigured === true;
  const canManage = Boolean(token && hasPermission('platform.subscriptions.manage'));

  const [tab, setTab] = useState<'schools' | 'plans'>('schools');
  const [plans, setPlans] = useState<SubscriptionPlanDto[]>([]);
  const [subs, setSubs] = useState<SchoolSubscriptionDto[]>([]);
  const [schools, setSchools] = useState<SchoolRecordDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [modalKind, setModalKind] = useState<null | 'plan' | 'assign'>(null);
  const [f1, setF1] = useState('');
  const [f2, setF2] = useState('');
  const [f3, setF3] = useState('');
  const [f4, setF4] = useState('');
  const [f5, setF5] = useState('');
  const [f6, setF6] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!token || !canManage) return;
    setLoading(true);
    setError(null);
    try {
      const [pl, sb, sc] = await Promise.all([
        domainApi.listSubscriptionPlans(token),
        domainApi.listAllSubscriptions(token),
        apiClient.listSchools(token),
      ]);
      setPlans(pl);
      setSubs(sb);
      setSchools(sc);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load subscriptions.');
    } finally {
      setLoading(false);
    }
  }, [token, canManage]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !modalKind) return;
    setFormErr(null);
    setSaving(true);
    try {
      if (modalKind === 'plan') {
        await domainApi.createSubscriptionPlan(token, {
          code: f1.toUpperCase(),
          name: f2,
          billingCycle: (f3 || 'termly') as BillingCycle,
          priceGhs: Number(f4),
          maxStudents: Number(f5 || 500),
          maxStaff: Number(f6 || 50),
        });
        toast.success('Subscription plan created.');
      } else {
        await domainApi.assignSubscription(token, {
          schoolId: f1,
          planId: f2,
          status: (f3 || 'active') as SubscriptionStatus,
          startDate: f4,
          endDate: f5,
          notes: f6 || undefined,
        });
        toast.success('School subscription assigned.');
      }
      setModalKind(null);
      setF1('');
      setF2('');
      setF3('');
      setF4('');
      setF5('');
      setF6('');
      await loadData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not save subscription.';
      setFormErr(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        meta="Phase 5 · SaaS Billing (GHS)"
        title="Subscriptions & Billing"
        description="Define EDUVO SaaS plans in Ghana Cedis (GHS) and manage termly or annual subscriptions per school."
        action={
          canManage ? (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => { setFormErr(null); setModalKind('plan'); }}>
                New plan
              </Button>
              <Button size="sm" onClick={() => { setFormErr(null); setModalKind('assign'); }}>
                Assign subscription
              </Button>
            </div>
          ) : undefined
        }
      />

      {!dbReady || !canManage ? (
        <Card padded={false}>
          <EmptyState
            title={!dbReady ? 'MySQL connection required' : session ? 'Platform Super Admin required' : 'Sign in to manage subscriptions'}
            description={
              !dbReady
                ? 'Configure DATABASE_URL in .env and run Prisma migrations to manage SaaS plans and school subscriptions.'
                : 'Only authenticated Platform Super Admin accounts can manage SaaS billing plans.'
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
      ) : (
        <>
          <Tabs
            ariaLabel="Subscription management tabs"
            activeValue={tab}
            onChange={setTab}
            items={[
              { value: 'schools', label: 'School Subscriptions' },
              { value: 'plans', label: 'Plan Catalog' },
            ]}
          />
          {tab === 'schools' ? (
            <Card title="School subscriptions" padded={false}>
              <DataTable
                columns={[
                  {
                    key: 'school',
                    header: 'School',
                    render: (r: SchoolSubscriptionDto) => (
                      <div>
                        <p className="font-medium text-slate-900">{r.schoolName ?? r.schoolId}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{r.planName ?? r.planCode}</p>
                      </div>
                    ),
                  },
                  { key: 'dates', header: 'Period', render: (r: SchoolSubscriptionDto) => <span className="font-mono text-xs">{r.startDate} → {r.endDate}</span> },
                  { key: 'amt', header: 'Amount', numeric: true, render: (r: SchoolSubscriptionDto) => formatGhs(r.amountGhs) },
                  { key: 'status', header: 'Status', render: (r: SchoolSubscriptionDto) => <span className="text-xs font-medium uppercase text-brand-700">{r.status}</span> },
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (r: SchoolSubscriptionDto) =>
                      r.status === 'active' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            void domainApi
                              .updateSubscriptionStatus(token!, r.id, 'past_due')
                              .then(() => loadData())
                          }
                        >
                          Mark past due
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            void domainApi
                              .updateSubscriptionStatus(token!, r.id, 'active')
                              .then(() => loadData())
                          }
                        >
                          Activate
                        </Button>
                      ),
                  },
                ]}
                rows={subs}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No school subscriptions assigned yet"
              />
            </Card>
          ) : (
            <Card title="Subscription plan catalog" padded={false}>
              <DataTable
                columns={[
                  {
                    key: 'plan',
                    header: 'Plan',
                    render: (r: SubscriptionPlanDto) => (
                      <div>
                        <p className="font-medium text-slate-900">{r.name}</p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500">{r.code}</p>
                      </div>
                    ),
                  },
                  { key: 'cycle', header: 'Cycle', render: (r: SubscriptionPlanDto) => <span className="capitalize">{r.billingCycle}</span> },
                  { key: 'price', header: 'Price', numeric: true, render: (r: SubscriptionPlanDto) => formatGhs(r.priceGhs) },
                  { key: 'seats', header: 'Limits', render: (r: SubscriptionPlanDto) => `${r.maxStudents} students · ${r.maxStaff} staff` },
                ]}
                rows={plans}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No plans defined yet"
                emptyDescription="Create a termly or annual plan before assigning it to schools."
              />
            </Card>
          )}
        </>
      )}

      <Modal
        open={Boolean(modalKind)}
        title={modalKind === 'plan' ? 'Create subscription plan' : 'Assign subscription to school'}
        onClose={() => setModalKind(null)}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {formErr && (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              {formErr}
            </p>
          )}
          {modalKind === 'plan' ? (
            <>
              <FormField id="pl-cd" label="Plan code" required>
                <Input id="pl-cd" value={f1} onChange={(e) => setF1(e.target.value.toUpperCase())} placeholder="PRO-TERM" />
              </FormField>
              <FormField id="pl-nm" label="Plan name" required>
                <Input id="pl-nm" value={f2} onChange={(e) => setF2(e.target.value)} placeholder="Standard Termly" />
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField id="pl-cy" label="Billing cycle">
                  <Select id="pl-cy" value={f3 || 'termly'} onChange={(e) => setF3(e.target.value)}>
                    <option value="termly">Termly</option>
                    <option value="annual">Annual</option>
                  </Select>
                </FormField>
                <FormField id="pl-pr" label="Price (GHS)" required>
                  <Input id="pl-pr" type="number" step="0.01" value={f4} onChange={(e) => setF4(e.target.value)} placeholder="1500.00" />
                </FormField>
                <FormField id="pl-ms" label="Max students">
                  <Input id="pl-ms" type="number" value={f5 || '500'} onChange={(e) => setF5(e.target.value)} />
                </FormField>
                <FormField id="pl-mt" label="Max staff">
                  <Input id="pl-mt" type="number" value={f6 || '50'} onChange={(e) => setF6(e.target.value)} />
                </FormField>
              </div>
            </>
          ) : (
            <>
              <FormField id="as-sc" label="School" required>
                <Select id="as-sc" value={f1} onChange={(e) => setF1(e.target.value)}>
                  <option value="">Select school</option>
                  {schools.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
                </Select>
              </FormField>
              <FormField id="as-pl" label="Plan" required>
                <Select id="as-pl" value={f2} onChange={(e) => setF2(e.target.value)}>
                  <option value="">Select plan</option>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatGhs(p.priceGhs)})</option>)}
                </Select>
              </FormField>
              <FormField id="as-st" label="Status">
                <Select id="as-st" value={f3 || 'active'} onChange={(e) => setF3(e.target.value)}>
                  <option value="trial">Trial</option>
                  <option value="active">Active</option>
                  <option value="past_due">Past due</option>
                </Select>
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField id="as-sd" label="Start date" required>
                  <Input id="as-sd" type="date" value={f4} onChange={(e) => setF4(e.target.value)} />
                </FormField>
                <FormField id="as-ed" label="End date" required>
                  <Input id="as-ed" type="date" value={f5} onChange={(e) => setF5(e.target.value)} />
                </FormField>
              </div>
              <FormField id="as-nt" label="Notes (optional)">
                <Input id="as-nt" value={f6} onChange={(e) => setF6(e.target.value)} />
              </FormField>
            </>
          )}
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setModalKind(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
