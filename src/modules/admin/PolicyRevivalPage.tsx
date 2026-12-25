import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Search } from 'lucide-react';
import api from '../../api/axiosInstance';
import { extractMessage } from '../../utils/formErrors';
import { formatDate, formatMoney } from '../../utils/format';
import { DetailRow, ModalField, ModalInput, ModalSelect } from '../../components/ui/AppModal';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import { ErrorNotice, Page, PageHeader } from '../../components/ui/Page';
import { planService } from './plans/planService';

interface Review {
  policy_id: string;
  policy_number: string;
  insurer_id: string;
  status: string;
  client_name: string;
  plan_name?: string;
  sum_assured?: number;
  doc?: string;
  documents: { index: number; label: string; download_url: string }[];
}

const messageOf = (error: unknown) => extractMessage(error, 'Unable to complete this action.');

const saveBlob = (blob: Blob, label: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = label;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const PolicyRevivalPage: React.FC = () => {
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [insurerId, setInsurerId] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [documentIndex, setDocumentIndex] = useState('');
  const [reference, setReference] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<'' | 'load' | 'download' | 'approve'>('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    planService.insurers().then(setCompanies)
      .catch(() => setError('Unable to load insurers. Refresh before reviewing a revival.'));
  }, []);

  const load = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('load');
    setError('');
    setMessage('');
    setReview(null);
    setConfirmed(false);
    setDocumentIndex('');
    try {
      // axiosInstance already unwraps { status, message, data }.
      const response = await api.get('/api/admin/policies/revival-review', {
        params: { insurer_id: insurerId, policy_number: policyNumber.trim() },
      });
      setReview(response.data);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy('');
    }
  };

  const download = async () => {
    const picked = review?.documents.find((item) => String(item.index) === documentIndex);
    if (!picked) return;
    setBusy('download');
    setError('');
    try {
      const response = await api.get(picked.download_url, { responseType: 'blob' });
      saveBlob(response.data, picked.label);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy('');
    }
  };

  const approve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!review || !confirmed) return;
    setBusy('approve');
    setError('');
    setMessage('');
    try {
      await api.post(`/api/admin/policies/${encodeURIComponent(review.policy_id)}/revival-approval`, {
        approval_reference: reference,
        effective_date: effectiveDate,
        approval_document_index: Number(documentIndex),
        insurer_approval_reviewed: confirmed,
      });
      setMessage('Insurer revival approval recorded.');
      setReview({ ...review, status: 'ACTIVE' });
      setConfirmed(false);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy('');
    }
  };

  const lapsed = review?.status === 'LAPSED';

  return (
    <Page>
      <PageHeader
        title="Insurer Revival"
        description="Record an approval the insurer has already issued. Paying the overdue premiums does not revive a policy by itself."
      />

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <form onSubmit={load} className="panel space-y-4 p-5">
            <h2 className="text-base font-semibold text-slate-900">1. Find the policy</h2>
            <ModalField label="Insurer" required>
              <ModalSelect value={insurerId} aria-label="Insurer" onChange={(e) => { setInsurerId(e.target.value); setReview(null); }}>
                <option value="">Select insurer</option>
                {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
              </ModalSelect>
            </ModalField>
            <ModalField label="Issued policy number" required>
              <ModalInput value={policyNumber} onChange={(e) => { setPolicyNumber(e.target.value); setReview(null); }} />
            </ModalField>
            <Button type="submit" isLoading={busy === 'load'} disabled={busy !== '' || !insurerId || !policyNumber.trim()}>
              {busy !== 'load' && <Search size={16} />} Load policy
            </Button>
          </form>

          {error && <ErrorNotice message={error} onDismiss={() => setError('')} />}
          {message && (
            <p role="status" className="flex items-center gap-2 rounded-[var(--radius-control)] border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">
              <CheckCircle2 size={18} aria-hidden="true" className="shrink-0" /> {message}
            </p>
          )}

          {review && (
            <section className="panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">{review.client_name}</h2>
                <Badge dot variant={lapsed ? 'error' : 'default'}>{review.status}</Badge>
              </div>
              <div className="mt-2">
                <DetailRow label="Policy number" value={review.policy_number} />
                <DetailRow label="Insurer" value={companies.find((c) => c.id === review.insurer_id)?.name || review.insurer_id} />
                <DetailRow label="Plan" value={review.plan_name || 'Check the contract'} />
                <DetailRow label="Sum assured" value={formatMoney(review.sum_assured, 'Check the contract')} />
                <DetailRow label="Commencement (AD)" value={formatDate(review.doc, 'Check the contract')} />
              </div>
            </section>
          )}
        </div>

        {review ? (
          <form onSubmit={approve} className="panel space-y-4 p-5">
            <h2 className="text-base font-semibold text-slate-900">2. Record the approval</h2>
            {!lapsed && (
              <p className="rounded-[var(--radius-control)] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Only a lapsed policy can be revived. This policy is {review.status.toLowerCase().replace(/_/g, ' ')}.
              </p>
            )}
            <ModalField label="Insurer approval document" required>
              <ModalSelect value={documentIndex} aria-label="Insurer approval document" onChange={(e) => { setDocumentIndex(e.target.value); setConfirmed(false); }}>
                <option value="">{review.documents.length ? 'Select an attached document' : 'No documents attached to this client'}</option>
                {review.documents.map((item) => <option key={item.index} value={item.index}>{item.label}</option>)}
              </ModalSelect>
            </ModalField>
            <Button type="button" variant="outline" size="sm" isLoading={busy === 'download'} disabled={busy !== '' || documentIndex === ''} onClick={() => void download()}>
              {busy !== 'download' && <Download size={15} />} Download document to check it
            </Button>
            <ModalField label="Insurer approval reference" required>
              <ModalInput maxLength={200} value={reference} onChange={(e) => { setReference(e.target.value); setConfirmed(false); }} />
            </ModalField>
            <ModalField label="Approval effective date (AD)" required>
              <ModalInput type="date" value={effectiveDate} onChange={(e) => { setEffectiveDate(e.target.value); setConfirmed(false); }} />
            </ModalField>
            <label className="flex items-start gap-3 text-sm leading-6 text-slate-700">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-700" />
              I reviewed the attached insurer approval and confirmed it applies to this policy, insurer and effective date.
            </label>
            <Button
              type="submit"
              isLoading={busy === 'approve'}
              disabled={busy !== '' || !confirmed || !reference.trim() || !effectiveDate || documentIndex === '' || !lapsed}
            >
              Record insurer approval
            </Button>
          </form>
        ) : (
          <div className="rounded-[var(--radius-panel)] border border-dashed border-surface-300 px-6 py-14 text-center text-sm text-slate-600">
            Load a policy to see its details and record the insurer&rsquo;s approval.
          </div>
        )}
      </div>
    </Page>
  );
};

export default PolicyRevivalPage;
