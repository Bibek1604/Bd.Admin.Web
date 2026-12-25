import { useEffect, useRef, useState } from 'react';
import { Page, PageHeader } from './ui/Page';
import { AlertCircle, Cake, Calculator, Download, FileText, History, Info, ShieldCheck } from 'lucide-react';

export interface CalculatorField { key: string; label: string; min: number; max: number; step: number; options?: number[] }
export interface CalculatorPlan {
  id?: string; engine?: 'WORKBOOK' | 'STANDARD'; category?: string; description?: string;
  rateSource?: { status: string; source: string; effectiveFrom: string | null; effectiveTo: string | null };
  code: string; name: string; sheet: string | null; fields: CalculatorField[]; defaults: Record<string, number>;
  frequencies: string[]; supportsWaiver: boolean; supportsAccident: boolean; supportsAdvance: boolean;
  notes: string[]; checks: { cell: string; formula: string }[];
}
export interface RateVersion {
  company_id?: string | null;
  id: string; label: string; status: string; source: string; effectiveFrom: string | null; effectiveTo: string | null;
  verificationNote?: string; overrides?: Record<string, Record<string, number>>;
  rates?: Record<string, Record<string, number>>;
}
export interface PremiumQuote {
  id: string; planCode: string; planName: string; premium: number; frequency: string; policyTerm: number;
  premiumPayingTerm: number; maturityAge: number; inputs: Record<string, number>; quoteDate: string;
  withWaiver: boolean; withAccident: boolean; canUseForEnrollment: boolean; warnings: string[];
  rateVersion: RateVersion; breakdown: { label: string; value: number; cell: string; formula: string | null }[];
  benefits: { label: string; value: number; cell: string }[];
  advance: null | { years: number; additionalAmount: number; totalIncludingCurrentPremium: number; assumedDiscountRate: number };
}
export interface CalculatorTransport {
  catalog: () => Promise<{ plans: CalculatorPlan[]; versions: RateVersion[] }>;
  calculate: (input: Record<string, unknown>) => Promise<PremiumQuote>;
  history: () => Promise<PremiumQuote[]>;
}
const modeLabels: Record<string, string> = { ANNUAL: 'Yearly', SEMI_ANNUAL: 'Half-yearly', QUARTERLY: 'Quarterly', SINGLE: 'Single premium' };
// Plans are shown the way the workbook names them, e.g. "Endowment (333)".
const planLabel = (name: string, code: string) => `${name} (${code})`;
const amount = (value: number) => new Intl.NumberFormat('en-NP', { maximumFractionDigits: 2 }).format(value);
const errorMessage = (error: unknown) => {
  const e = error as { response?: { data?: { message?: string } }; message?: string };
  return e.response?.data?.message || e.message || 'Unable to complete this request.';
};
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export default function PremiumCalculator({ transport, onApply, convertBs, initialPlanCode }: {
  transport: CalculatorTransport; onApply?: (quote: PremiumQuote) => void; convertBs?: (date: string) => string; initialPlanCode?: string;
}) {
  const [plans, setPlans] = useState<CalculatorPlan[]>([]), [versions, setVersions] = useState<RateVersion[]>([]);
  const [planCode, setPlanCode] = useState('333'), [versionId, setVersionId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({}), [frequency, setFrequency] = useState('ANNUAL');
  const [quoteDate, setQuoteDate] = useState(today), [waiver, setWaiver] = useState(false), [accident, setAccident] = useState(false);
  const [advanceYears, setAdvanceYears] = useState('0'), [birthDate, setBirthDate] = useState(''), [calendar, setCalendar] = useState('AD');
  const [quote, setQuote] = useState<PremiumQuote | null>(null), [history, setHistory] = useState<PremiumQuote[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const revision = useRef(0);
  const plan = plans.find(p => p.code === planCode);
  const clearResult = () => { revision.current++; setQuote(null); setError(''); };
  useEffect(() => {
    let active = true;
    transport.catalog().then(data => {
      if (!active) return;
      setPlans(data.plans); setVersions(data.versions);
      setVersionId(data.versions.find(v => v.status === 'VERIFIED' && v.effectiveFrom && v.effectiveFrom <= today() && (!v.effectiveTo || v.effectiveTo >= today()))?.id || data.versions[0]?.id || '');
      const initial = data.plans.find(p => p.code === initialPlanCode) || data.plans.find(p => p.code === '333') || data.plans[0];
      if (initial) { setPlanCode(initial.code); setFrequency(initial.frequencies.includes('ANNUAL') ? 'ANNUAL' : initial.frequencies[0] || 'ANNUAL'); setValues(Object.fromEntries(Object.entries(initial.defaults).map(([k,v]) => [k, String(k === 'accidentalCover' ? 0 : v)]))); }
    }).catch(e => active && setError(errorMessage(e))).finally(() => active && setLoading(false));
    transport.history().then(data => active && setHistory(data)).catch(() => { /* Quoting remains usable if history fails. */ });
    return () => { active = false; };
  }, [transport, initialPlanCode]);
  const selectPlan = (code: string) => {
    clearResult(); const next = plans.find(p => p.code === code); if (!next) return;
    setPlanCode(code); setFrequency(next.frequencies.includes('ANNUAL') ? 'ANNUAL' : next.frequencies[0] || 'ANNUAL'); setWaiver(false); setAccident(false); setAdvanceYears('0');
    setValues(Object.fromEntries(Object.entries(next.defaults).map(([k,v]) => [k, String(k === 'accidentalCover' ? 0 : v)])));
  };
  const calculate = async (event: React.FormEvent) => {
    event.preventDefault(); if (!plan || busy) return;
    clearResult(); const snapshot = revision.current; setBusy(true);
    try {
      const result = await transport.calculate({ planCode, versionId, frequency, quoteDate, ...Object.fromEntries(plan.fields.map(f => [f.key, values[f.key] === '' ? null : Number(values[f.key])])), withWaiver: waiver, withAccident: accident, ...(plan.supportsAdvance ? { advanceYears: Number(advanceYears) } : {}) });
      if (snapshot === revision.current) setQuote(result);
      setHistory(prev => [result, ...prev].slice(0, 30));
    } catch (e) { if (snapshot === revision.current) setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const useBirthDate = () => {
    try {
      const ad = calendar === 'BS' && convertBs ? convertBs(birthDate) : birthDate;
      const birth = new Date(`${ad}T00:00:00Z`), asOf = new Date(`${quoteDate}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ad) || Number.isNaN(birth.getTime()) || birth.toISOString().slice(0,10) !== ad || birth > asOf) throw new Error('Enter a valid birth date on or before the quote date.');
      let age = asOf.getUTCFullYear() - birth.getUTCFullYear();
      if (asOf.getUTCMonth() < birth.getUTCMonth() || (asOf.getUTCMonth() === birth.getUTCMonth() && asOf.getUTCDate() < birth.getUTCDate())) age--;
      clearResult(); setValues(prev => ({ ...prev, age: String(age) }));
    } catch (e) { setError(errorMessage(e)); }
  };
  const downloadQuote = () => {
    if (!quote) return;
    const blob = new Blob([JSON.stringify(quote, null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = `LIC-${quote.planCode}-quote-${quote.id}.json`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  // Shared design-system styles (match ui/Input, ui/Button and the agent pages).
  const inputClass = 'mt-1.5 block h-10 pointer-coarse:h-11 w-full rounded-xl border border-surface-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-brand-700 focus:outline-none transition-colors';
  const labelClass = 'block text-sm font-medium leading-5 text-slate-700';
  const cardClass = 'panel';
  const sectionTitle = 'flex items-center gap-2 text-base font-semibold text-slate-900';
  const checkboxClass = 'h-4 w-4 rounded border-surface-300 accent-brand-700';
  if (loading) return <Page>
    <p role="status" className="sr-only">Loading calculator plans…</p>
    <div className="h-14 w-72 rounded-xl bg-surface-100 animate-pulse" />
    <div className="grid gap-6 lg:grid-cols-2"><div className="h-96 rounded-2xl bg-surface-100 animate-pulse" /><div className="h-96 rounded-2xl bg-surface-100 animate-pulse" /></div>
  </Page>;
  return <Page>
    <PageHeader title="Premium Calculator" description="Check if a customer is eligible, work out the premium and explain the benefits." />

    {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertCircle size={18} className="mt-0.5 shrink-0" /><span>{error}</span></div>}

    <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
      <form onSubmit={calculate} className={`${cardClass} space-y-5 p-5 lg:p-6`}>
        <h2 className={sectionTitle}><FileText size={18} className="text-brand-700" aria-hidden="true" />Customer and plan details</h2>
        <label className={labelClass}>Plan<select className={inputClass} value={planCode} onChange={e => selectPlan(e.target.value)}>{plans.map(p => <option key={p.code} value={p.code}>{planLabel(p.name, p.code)}</option>)}</select></label>
        {plan?.engine === 'STANDARD' ? <>
          <div className="rounded-xl border border-surface-200 bg-surface-50/60 px-4 py-3 text-sm"><p className="font-medium text-slate-700">Plan rates</p><p className="mt-0.5 text-slate-500">{plan.rateSource?.source || 'Entered by admin'} · {plan.rateSource?.status === 'VERIFIED' ? 'Verified' : 'Reference'}</p></div>
          {plan.rateSource?.status !== 'VERIFIED' && <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><Info size={16} className="mt-0.5 shrink-0" />These plan rates have not been verified. You can calculate estimates, but they cannot be applied to enrollment until an admin verifies them.</p>}
        </> : <>
          <label className={labelClass}>Rate version<select className={inputClass} value={versionId} onChange={e => { clearResult(); setVersionId(e.target.value); }}>{versions.map(v => <option key={v.id} value={v.id}>{v.label} ({v.status === 'VERIFIED' ? 'Verified' : 'Reference'})</option>)}</select></label>
          {versions.find(v => v.id === versionId)?.status !== 'VERIFIED' && <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><Info size={16} className="mt-0.5 shrink-0" />Historical reference rates. You can calculate estimates, but these cannot be applied to enrollment until an admin verifies the rates and rules.</p>}
        </>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Quote date (AD)<input required type="date" className={inputClass} value={quoteDate} onChange={e => { clearResult(); setQuoteDate(e.target.value); }} /></label>
          <label className={labelClass}>Payment frequency<select className={inputClass} value={frequency} onChange={e => { clearResult(); setFrequency(e.target.value); }}>{plan?.frequencies.map(f => <option key={f} value={f}>{modeLabels[f]}</option>)}</select></label>
          {plan?.fields.map(f => <label key={f.key} className={labelClass}>{f.label}{f.options ? <select className={inputClass} value={values[f.key] || ''} onChange={e => { clearResult(); setValues(prev => ({ ...prev, [f.key]: e.target.value })); }}>{f.options.map(v => <option key={v} value={v}>{v}</option>)}</select> : <input required type="number" className={inputClass} min={f.min} max={f.max} step={f.step} value={values[f.key] ?? ''} onChange={e => { clearResult(); setValues(prev => ({ ...prev, [f.key]: e.target.value })); }} />}</label>)}
        </div>
        <details className="rounded-xl border border-surface-200 bg-surface-50/60 p-4"><summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700"><Cake size={16} className="text-brand-700" />Calculate completed age from birth date</summary><div className="mt-3 flex flex-wrap items-end gap-3">
          {convertBs && <label className={labelClass}>Calendar<select className={inputClass} value={calendar} onChange={e => setCalendar(e.target.value)}><option>AD</option><option>BS</option></select></label>}
          <label className={`${labelClass} min-w-40 flex-1`}>Birth date ({calendar})<input className={inputClass} type={calendar === 'AD' ? 'date' : 'text'} placeholder="YYYY-MM-DD" value={birthDate} onChange={e => setBirthDate(e.target.value)} /></label>
          <button type="button" className="h-10 pointer-coarse:h-11 rounded-xl border border-surface-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-surface-50" onClick={useBirthDate}>Use age</button>
        </div><p className="mt-2 text-xs text-slate-500">Uses completed years on the quote date. Confirm the insurer’s age convention before issuing a policy.</p></details>
        {plan?.supportsWaiver && <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700"><input type="checkbox" className={checkboxClass} checked={waiver} onChange={e => { clearResult(); setWaiver(e.target.checked); }} />Include premium-waiver benefit</label>}
        {planCode === '359' && <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700"><input type="checkbox" className={checkboxClass} checked={accident} onChange={e => { clearResult(); setAccident(e.target.checked); }} />Include accidental benefit</label>}
        {plan?.supportsAdvance && <label className={labelClass}>Future yearly premiums to pay in advance<input type="number" min="0" step="1" className={inputClass} value={advanceYears} onChange={e => { clearResult(); setAdvanceYears(e.target.value); }} /><span className="mt-1 block text-xs text-slate-500">Enter 0 for no advance payment. Advance payments use yearly mode.</span></label>}
        {plan?.notes.map(note => <p key={note} className="flex items-start gap-2 text-sm text-slate-500"><Info size={14} className="mt-0.5 shrink-0 text-slate-500" />{note}</p>)}
        <button disabled={busy || !plan || !versionId} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-800 disabled:pointer-events-none disabled:opacity-60">{busy ? 'Calculating…' : 'Calculate premium'}</button>
      </form>
      <section aria-live="polite" className="space-y-4 lg:sticky lg:top-20">
        {!quote ? <div className="rounded-2xl border border-dashed border-surface-300 bg-white p-10 text-center"><div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-surface-100 text-slate-500"><Calculator size={22} /></div><h2 className="font-semibold text-slate-700">Your quote will appear here</h2><p className="mt-1 text-sm text-slate-500">Select a plan and enter the customer’s details. The system checks eligibility before calculating a premium.</p></div> : <>
          <div className="rounded-2xl bg-brand-800 p-6 text-white">
            <div>
              <p className="text-sm text-white/90">{planLabel(quote.planName, quote.planCode)}</p>
              <h2 className="mt-1 text-3xl font-semibold tabular-nums">Rs {amount(quote.premium)}</h2>
              <p className="mt-1 text-sm text-white/90">{modeLabels[quote.frequency]} premium per payment</p>
              <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
                <p className="rounded-lg bg-white/10 px-3 py-2">Policy term: {quote.policyTerm} years</p>
                <p className="rounded-lg bg-white/10 px-3 py-2">{quote.frequency === 'SINGLE' ? 'One payment at commencement' : `Pay premiums for ${quote.premiumPayingTerm} years`}</p>
                <p className="rounded-lg bg-white/10 px-3 py-2">Age at policy end: {quote.maturityAge}</p>
                <p className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2">{quote.canUseForEnrollment ? <ShieldCheck size={14} /> : <Info size={14} />}{quote.canUseForEnrollment ? 'Verified for quote date' : 'Reference estimate'}</p>
              </div>
            </div>
          </div>
          {quote.warnings.map(w => <p key={w} className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertCircle size={16} className="mt-0.5 shrink-0" />{w}</p>)}
          <div className={`${cardClass} overflow-hidden`}><h3 className="border-b border-surface-100 px-5 py-4 text-sm font-semibold text-slate-900">Premium breakdown</h3><div className="overflow-x-auto"><table className="w-full text-sm"><tbody className="divide-y divide-surface-100">{quote.breakdown.map((item,i) => <tr key={`${item.cell}-${i}`} className="transition-colors hover:bg-surface-50/70"><td className="px-5 py-2.5 text-slate-600">{item.label}</td><td className="px-5 py-2.5 text-right font-semibold tabular-nums text-slate-900">{amount(item.value)}</td></tr>)}</tbody></table></div></div>
          {quote.benefits.length > 0 && <div className={`${cardClass} p-5`}><h3 className="text-sm font-semibold text-slate-900">Benefit illustration</h3><dl className="mt-3 divide-y divide-surface-100">{quote.benefits.map((b,i) => <div key={`${b.cell}-${i}`} className="flex justify-between gap-4 py-2.5 text-sm"><dt className="text-slate-600">{b.label}</dt><dd className="whitespace-nowrap font-semibold text-slate-900">Rs {amount(b.value)}</dd></div>)}</dl><p className="mt-3 text-xs text-slate-500">Illustrations are separate from the premium quote. Estimated bonuses are not guaranteed.</p></div>}
          {quote.advance && <div className={`${cardClass} p-5`}><h3 className="text-sm font-semibold text-slate-900">Advance payment illustration</h3><p className="mt-2 text-sm text-slate-700">{quote.advance.years} future premiums: <span className="font-semibold">Rs {amount(quote.advance.additionalAmount)}</span></p><p className="text-sm text-slate-700">Including the current premium: <span className="font-semibold">Rs {amount(quote.advance.totalIncludingCurrentPremium)}</span></p><p className="mt-2 text-xs text-slate-500">Uses the workbook’s 5% annual discount assumption; confirm it with the insurer.</p></div>}
          <div className={`${cardClass} p-5 text-sm`}><p className="font-semibold text-slate-700">Rate version: {quote.rateVersion.label}</p><p className="mt-1 break-words text-slate-500">Source: {quote.rateVersion.source}</p><p className="mt-1 break-all text-xs text-slate-500">Quote ID: {quote.id}</p><div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={downloadQuote} className="inline-flex h-10 items-center gap-2 rounded-xl border border-surface-200 bg-white px-4 font-semibold text-slate-700 transition-all hover:border-surface-300 hover:bg-surface-50"><Download size={15} />Download quote</button>{onApply && <button type="button" disabled={!quote.canUseForEnrollment} onClick={() => onApply(quote)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-brand-700 bg-brand-700 px-4 font-semibold text-white transition-all hover:bg-brand-800 disabled:pointer-events-none disabled:opacity-60">Use for enrollment</button>}</div></div>
        </>}
      </section>
    </div>
    {history.length > 0 && <section className={`${cardClass} p-6`}><h2 className={sectionTitle}><History size={18} className="text-brand-700" aria-hidden="true" />Your recent quotes</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{history.map(q => <button key={q.id} type="button" onClick={() => { clearResult(); setQuote(q); }} className="group rounded-xl border border-surface-100 bg-white p-4 text-left text-sm transition-all hover:border-brand-500 hover:bg-brand-50"><span className="block font-semibold text-slate-900 group-hover:text-brand-700">{planLabel(q.planName, q.planCode)}</span><span className="mt-1 block font-semibold text-slate-700">Rs {amount(q.premium)}, {modeLabels[q.frequency]}</span><span className="mt-2 flex items-center gap-2 text-xs text-slate-500">{q.quoteDate}<span className={q.canUseForEnrollment ? 'rounded-md bg-brand-50 px-1.5 py-0.5 font-semibold text-brand-700' : 'rounded-md bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700'}>{q.canUseForEnrollment ? 'Verified' : 'Reference'}</span></span></button>)}</div></section>}
  </Page>;
}
