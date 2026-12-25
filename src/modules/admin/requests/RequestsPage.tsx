import React, { useEffect, useState } from 'react';
import { Check, ClipboardList, RefreshCcw, X } from 'lucide-react';
import Pagination from '../../../components/ui/Pagination';
import Badge from '../../../components/ui/Badge';
import Button from '../../../components/ui/Button';
import DataTable, { type Column } from '../../../components/ui/DataTable';
import { EmptyState, ErrorNotice, ErrorState, LoadingState, Page, PageHeader, SuccessNotice, Toolbar, ToolbarSelect } from '../../../components/ui/Page';
import { DEFAULT_PAGE_SIZE } from '../../../hooks/usePagination';
import { formatDateTime } from '../../../utils/format';
import { useRequests } from './useRequests';
import { type AgentRequest, type RequestStatus } from './requestsService';
import { useConfirm } from '../../../components/ui/ConfirmDialog';

/** "23 Dec 2026, 14:54", with the time on its own line so the table fits a small laptop. */
const SubmittedAt: React.FC<{ value: unknown }> = ({ value }) => {
  const [date, time] = formatDateTime(value).split(', ');
  return <><span className="whitespace-nowrap">{date}{time && ','}</span>{time && <> <span className="block">{time}</span></>}</>;
};

const STATUS_BADGE: Record<RequestStatus, { label: string; variant: 'warning' | 'success' | 'error' }> = {
  PENDING: { label: 'Pending', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'error' },
};

type Notice = { kind: 'success' | 'error'; text: string } | null;

const RequestsPage: React.FC = () => {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<RequestStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [notice, setNotice] = useState<Notice>(null);
  const confirm = useConfirm();

  // Search is server-side, so wait for the admin to stop typing instead of
  // firing one request per keystroke into the client-side rate limiter.
  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { requests, total, loading, error, busyId, refetch, decide } = useRequests({
    page, pageSize, status: statusFilter, search,
  });

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // Clamp back into range when the list shrinks (e.g. after a filter change).
  useEffect(() => {
    if (!loading && page > totalPages) setPage(totalPages);
  }, [loading, page, totalPages]);

  const handleDecision = async (r: AgentRequest, action: 'approve' | 'reject') => {
    const approving = action === 'approve';
    const ok = await confirm({
      title: approving ? 'Approve this request?' : 'Reject this request?',
      message: approving
        ? 'The person will be told their access request was approved.'
        : 'The person will be told their access request was not approved.',
      details: [
        { label: 'Name', value: r.name },
        { label: 'Email', value: r.email },
        { label: 'Phone', value: r.phone },
        { label: 'Submitted', value: formatDateTime(r.created_at) },
      ],
      confirmLabel: approving ? 'Approve' : 'Reject',
      tone: approving ? 'success' : 'danger',
    });
    if (!ok) return;
    setNotice(null);
    try {
      await decide(r.id, action);
      setNotice({ kind: 'success', text: `Request from ${r.name} ${action === 'approve' ? 'approved' : 'rejected'}.` });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.errorMessage || err.message || `Could not ${action} the request.` });
    }
  };

  const columns: Column<AgentRequest>[] = [
    {
      header: 'Name',
      cell: (r) => (
        <div className="max-w-[16rem] break-words">
          <p className="font-medium text-slate-900">{r.name}</p>
          {r.agent?.full_name && <p className="text-xs text-slate-600">Agent: {r.agent.full_name}</p>}
        </div>
      ),
    },
    { header: 'Email', cell: (r) => (r.email ? <span className="block max-w-[18rem] break-words">{r.email.split('@')[0]}<wbr />{r.email.slice(r.email.split('@')[0].length)}</span> : <span className="text-slate-500">-</span>) },
    { header: 'Phone', cell: (r) => r.phone },
    { header: 'Submitted', cell: (r) => <SubmittedAt value={r.created_at} />, hideBelowLg: true },
    {
      header: 'Status',
      cell: (r) => {
        const badge = STATUS_BADGE[r.status] ?? STATUS_BADGE.PENDING;
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge variant={badge.variant} dot>{badge.label}</Badge>
            {r.status !== 'PENDING' && r.reviewed_at && (
              <span className="text-xs text-slate-600">
                {formatDateTime(r.reviewed_at)}{r.reviewer?.username ? ` by ${r.reviewer.username}` : ''}
              </span>
            )}
          </div>
        );
      },
    },
    {
      header: 'Actions',
      align: 'right',
      cell: (r) =>
        r.status === 'PENDING' ? (
          <div className="flex items-center justify-end gap-1">
            <Button size="sm" variant="outline" aria-label="Approve request" disabled={busyId === r.id} onClick={() => handleDecision(r, 'approve')}>
              <Check size={15} aria-hidden="true" className="text-brand-700" /> Approve
            </Button>
            <Button size="sm" variant="ghost" aria-label="Reject request" disabled={busyId === r.id} onClick={() => handleDecision(r, 'reject')}>
              <X size={15} aria-hidden="true" className="text-rose-700" /> Reject
            </Button>
          </div>
        ) : (
          <span className="text-sm text-slate-600">Done</span>
        ),
    },
  ];

  const filtersActive = statusFilter !== 'ALL' || search.trim() !== '';

  return (
    <Page>
      <PageHeader
        title="Requests"
        description="Access requests sent from the login page by people without an account. Approve or reject pending ones."
        actions={
          <Button variant="outline" onClick={refetch} disabled={loading}>
            <RefreshCcw size={16} /> Refresh
          </Button>
        }
      />

      <Toolbar value={searchInput} onChange={setSearchInput} placeholder="Search by name, email or phone">
        <ToolbarSelect
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value as RequestStatus | 'ALL'); setPage(1); }}
          aria-label="Filter by status"
        >
          <option value="ALL">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </ToolbarSelect>
      </Toolbar>

      {notice && (notice.kind === 'error'
        ? <ErrorNotice message={notice.text} onDismiss={() => setNotice(null)} />
        : <SuccessNotice message={notice.text} onDismiss={() => setNotice(null)} />)}

      {error ? (
        <ErrorState title="Couldn't load requests" message={error} onRetry={refetch} />
      ) : loading && requests.length === 0 ? (
        <LoadingState label="Loading requests…" />
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={20} />}
          title={filtersActive ? 'No matching requests' : 'No requests yet'}
          description={
            filtersActive
              ? 'Try a different search term or status filter.'
              : 'Requests sent with Request Access on the login page will appear here.'
          }
        />
      ) : (
        <>
          <DataTable columns={columns} rows={requests} rowKey={(r) => r.id} />
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            totalPages={totalPages}
            startIndex={total === 0 ? 0 : (page - 1) * pageSize + 1}
            endIndex={Math.min(page * pageSize, total)}
            onPageChange={setPage}
            onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          />
        </>
      )}
    </Page>
  );
};

export default RequestsPage;
