import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, ChevronRight, ClipboardList, FileText, Inbox, Shield, UserCheck, Users } from 'lucide-react';
import { getDashboardStats, type DashboardStats } from './dashboardService';
import { requestsService } from '../requests/requestsService';
import { websiteService } from '../website/websiteService';
import { ErrorState, LoadingState, Page, PageHeader, Panel, StatCard } from '../../../components/ui/Page';
import { cn } from '../../../utils/cn';
import { extractMessage } from '../../../utils/formErrors';
import { formatNumber } from '../../../utils/format';

/**
 * How one total splits up: a single bar plus the figures in words, so nothing
 * depends on colour. A null value could not be counted. It is shown as
 * unavailable, never as zero: "0 lapsed policies" is a specific, reassuring
 * claim, and making it up is worse than admitting the number is missing.
 */
const Split: React.FC<{ total: number; parts: { label: string; hint?: string; value: number | null; color: string }[] }> = ({ total, parts }) => (
  <>
    <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-surface-200">
      {parts.map((p) => (p.value ? <div key={p.label} className={cn('min-w-1', p.color)} style={{ flexGrow: p.value, flexBasis: 0 }} /> : null))}
    </div>
    <dl className="mt-4 divide-y divide-surface-200">
      {parts.map((p) => (
        <div key={p.label} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
          <dt className="flex items-baseline gap-2.5 text-slate-700">
            <span aria-hidden="true" className={cn('h-2.5 w-2.5 shrink-0 rounded-sm', p.color)} />
            <span>{p.label}{p.hint && <span className="block text-xs text-slate-600">{p.hint}</span>}</span>
          </dt>
          <dd className="shrink-0 tabular-nums text-slate-900">
            {p.value === null
              ? <span className="text-slate-600" title="This figure could not be calculated. Reload to try again.">Unavailable</span>
              : <><strong className="font-semibold">{formatNumber(p.value)}</strong>{total > 0 && <span className="text-slate-600"> ({p.value > 0 && p.value / total < 0.01 ? 'under 1' : Math.round((p.value / total) * 100)}%)</span>}</>}
          </dd>
        </div>
      ))}
    </dl>
  </>
);

/** Something waiting for the admin. `count` is null while loading or when it could not be read. */
const TodoCard: React.FC<{ to: string; icon: React.ReactNode; label: string; count: number | null; none: string; action: string }> = ({ to, icon, label, count, none, action }) => (
  <Link to={to} className="panel group flex items-center gap-4 p-4 transition-colors hover:bg-surface-50">
    <span aria-hidden="true" className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', count ? 'bg-amber-50 text-amber-800' : 'bg-surface-100 text-slate-600')}>{icon}</span>
    <span className="min-w-0 flex-1">
      <span className="block font-medium text-slate-900">{count === null ? label : count === 0 ? none : `${formatNumber(count)} ${label}`}</span>
      <span className="block text-sm text-slate-600">{action}</span>
    </span>
    <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-slate-500 group-hover:text-slate-800" />
  </Link>
);

const OverviewPage: React.FC = () => {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingRequests, setPendingRequests] = useState<number | null>(null);
  const [newMessages, setNewMessages] = useState<number | null>(null);

  const fetchStats = useCallback(
    () =>
      getDashboardStats()
        .then(setStats)
        .catch((err) => setLoadError(extractMessage(err, 'Could not load the dashboard totals.'))),
    [],
  );

  useEffect(() => { void fetchStats(); }, [fetchStats]);

  // Only the totals are needed, so one row of each list is asked for. If either
  // fails the card still links to its page, without a number.
  useEffect(() => {
    requestsService.getRequests({ page: 1, limit: 1, status: 'PENDING' }).then((r) => setPendingRequests(r.total)).catch(() => {});
    websiteService.getMessages({ page: 1, limit: 1, status: 'NEW' }).then((r) => setNewMessages(r.total)).catch(() => {});
  }, []);

  const retry = () => {
    setLoadError(null);
    void fetchStats();
  };

  const header = <PageHeader title="Overview" description="What needs your attention, and the totals across the platform." />;

  // Never render made-up zeros: a failed load says so and offers a retry.
  if (loadError) {
    return (
      <Page>
        {header}
        <ErrorState title="Couldn't load the dashboard" message={loadError} onRetry={retry} />
      </Page>
    );
  }
  if (!stats) {
    return (
      <Page>
        {header}
        <LoadingState label="Loading totals…" />
      </Page>
    );
  }

  const { summary } = stats;
  const totalPolicies = stats.total_policies ?? 0;
  const totalAgents = stats.total_agents ?? 0;
  const lapsed = summary?.lapsed_policies ?? null;
  // Overdue covers unpaid 1 to 6 months plus lapsed. Policies unpaid for 1 to 6
  // months used to be counted here as active.
  const overdue = summary?.overdue_premiums ?? null;
  const unpaid = overdue === null || lapsed === null ? null : Math.max(0, overdue - lapsed);
  // Only an agent account can be inactive, so this is a count of agents.
  const inactiveAgents = Math.min(totalAgents, summary?.inactive_members ?? 0);

  return (
    <Page>
      {header}

      <div className="grid gap-4 md:grid-cols-2">
        <TodoCard to="/requests" icon={<ClipboardList size={19} />} count={pendingRequests} label={pendingRequests === 1 ? 'access request waiting' : pendingRequests === null ? 'Access requests' : 'access requests waiting'} none="No access requests waiting" action="Approve or reject people asking for an account" />
        <TodoCard to="/messages" icon={<Inbox size={19} />} count={newMessages} label={newMessages === 1 ? 'new message' : newMessages === null ? 'Messages' : 'new messages'} none="No new messages" action="Read messages sent from the website" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Clients" value={formatNumber(stats.total_users ?? 0)} icon={<Users size={18} />} />
        <StatCard label="Policies" value={formatNumber(totalPolicies)} icon={<FileText size={18} />} />
        <StatCard label="Agents" value={formatNumber(totalAgents)} icon={<UserCheck size={18} />} />
        <StatCard label="Companies" value={formatNumber(stats.total_companies ?? 0)} icon={<Briefcase size={18} />} />
        <StatCard label="Admins" value={formatNumber(stats.total_admins ?? 0)} icon={<Shield size={18} />} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title="Premium status" description="All policies, by how late the premium is.">
          <Split
            total={totalPolicies}
            parts={[
              { label: 'Active', value: overdue === null ? null : Math.max(0, totalPolicies - overdue), color: 'bg-brand-700' },
              { label: 'Inactive', hint: 'Unpaid for 1 to 6 months', value: unpaid, color: 'bg-amber-500' },
              { label: 'Lapsed', hint: 'Unpaid for more than 6 months', value: lapsed, color: 'bg-rose-600' },
            ]}
          />
        </Panel>
        <Panel title="Agent accounts" description="Inactive agents cannot sign in.">
          <Split
            total={totalAgents}
            parts={[
              { label: 'Active', value: totalAgents - inactiveAgents, color: 'bg-brand-700' },
              { label: 'Inactive', value: inactiveAgents, color: 'bg-slate-500' },
            ]}
          />
        </Panel>
      </div>
    </Page>
  );
};

export default OverviewPage;
