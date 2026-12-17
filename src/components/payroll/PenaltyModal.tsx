'use client';

import React, { useEffect, useState } from 'react';
import { Penalty, PenaltyCategory, PenaltyPolicy } from '../../lib/types/payroll';
import { Branch, Mentor } from '../../lib/types/models';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Alert } from '../ui/Alert';
import { useAuth } from '../../lib/auth/AuthContext';
import { db } from '../../lib/db/store';
import { ShieldAlert, CheckCircle, XCircle, RefreshCw, AlertCircle } from 'lucide-react';
import { formatCurrency, formatDateTime, getCurrencySymbol, getSystemCurrency } from '../../lib/utils/formatters';

export interface PenaltyModalProps {
  isOpen: boolean;
  onClose: () => void;
  penaltyToView?: Penalty | null;
  onSaved: () => void;
  initialMentorId?: string;
}

export function PenaltyModal({
  isOpen,
  onClose,
  penaltyToView,
  onSaved,
  initialMentorId,
}: PenaltyModalProps) {
  const { currentUser, isAdmin, isMentor } = useAuth();
  const [mentors, setMentors] = useState<Mentor[]>(() => db.getMentors());
  const [branches, setBranches] = useState<Branch[]>(() => db.getBranches());
  const initialMentor = mentors.find((mentor) => mentor.id === initialMentorId) || mentors[0];

  // Form State for new penalty
  const [mentorId, setMentorId] = useState(initialMentor?.id || '');
  const [branchId, setBranchId] = useState(initialMentor?.branchId || branches[0]?.id || '');
  const [category, setCategory] = useState<PenaltyCategory>('LATE_CANCELLATION');
  const [selectedPolicyId, setSelectedPolicyId] = useState<string>('');
  const [amount, setAmount] = useState('35.00');
  const [reason, setReason] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');

  // Workflow states
  const [rejectionReason, setRejectionReason] = useState('');
  const [reversalReason, setReversalReason] = useState('');
  const [waiveReason, setWaiveReason] = useState('');
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [showReverseInput, setShowReverseInput] = useState(false);
  const [showWaiveInput, setShowWaiveInput] = useState(false);
  const [disputeNote, setDisputeNote] = useState('');
  const [showDisputeInput, setShowDisputeInput] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [policies, setPolicies] = useState<PenaltyPolicy[]>([]);
  const isViewing = Boolean(penaltyToView);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setShowRejectInput(false);
    setShowReverseInput(false);
    setShowWaiveInput(false);
    setShowDisputeInput(false);
    setWaiveReason('');
    setRejectionReason('');
    setReversalReason('');
    setDisputeNote('');
  }, [isOpen, penaltyToView?.id]);

  useEffect(() => {
    if (!isOpen || isViewing) return;
    let cancelled = false;
    void Promise.all([
      fetch('/api/mentors').then((r) => r.json()).catch(() => null),
      fetch('/api/branches').then((r) => r.json()).catch(() => null),
      fetch('/api/penalty-policies').then((r) => r.json()).catch(() => null),
    ]).then(([mentorRes, branchRes, policyRes]) => {
      if (cancelled) return;
      const loadedMentors: Mentor[] = mentorRes?.mentors || db.getMentors();
      const loadedBranches: Branch[] = branchRes?.branches || db.getBranches();
      setMentors(loadedMentors);
      setBranches(loadedBranches);

      const targetMentor =
        loadedMentors.find((m) => m.id === initialMentorId) || loadedMentors[0];
      if (targetMentor) {
        setMentorId(targetMentor.id);
        setBranchId(targetMentor.branchId || loadedBranches[0]?.id || '');
      } else if (loadedBranches[0]) {
        setBranchId(loadedBranches[0].id);
      }

      if (policyRes?.success && Array.isArray(policyRes.policies)) {
        setPolicies(policyRes.policies);
        if (policyRes.policies[0]) {
          setSelectedPolicyId(policyRes.policies[0].id);
          setCategory(policyRes.policies[0].name);
          setAmount(String(policyRes.policies[0].defaultAmount || policyRes.policies[0].rateValue || 0));
        }
      } else if (policyRes?.error) {
        setErrorMsg(policyRes.error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialMentorId, isOpen, isViewing]);

  const handleSubmitNew = async () => {
    if (!mentorId || !branchId) {
      setErrorMsg('Please select a mentor and branch.');
      return;
    }
    if (!reason.trim()) {
      setErrorMsg('Mandatory reason is required to submit a penalty.');
      return;
    }
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid monetary amount.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const response = await fetch('/api/penalties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mentorId,
          branchId,
          category,
          policyId: selectedPolicyId || undefined,
          reason,
          amount: parsedAmount,
          evidenceNote,
          evidenceUrl,
          createdBy: currentUser.id,
          createdByName: currentUser.name,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setErrorMsg(result.error || 'Unable to submit penalty.');
        return;
      }
      const pen = result;

      db.logAudit({
        userId: currentUser.id,
        userName: currentUser.name,
        userRole: currentUser.role,
        action: 'PENALTY_SUBMITTED',
        entityType: 'Penalty',
        entityId: pen.id,
        details: `Submitted ${formatCurrency(parsedAmount)} penalty for ${pen.mentorName} (${category}): ${reason}`,
      });

      setReason('');
      setEvidenceNote('');
      onSaved();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePatchAction = async (
    action: 'WAIVE' | 'SUBMIT' | 'APPROVE' | 'REJECT' | 'REVERSE',
    actionReason?: string
  ) => {
    if (!penaltyToView) return;
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const response = await fetch('/api/penalties', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: penaltyToView.id,
          action,
          reason: actionReason,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || `Unable to ${action.toLowerCase()} penalty.`);
      }
      onSaved();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApprove = () => void handlePatchAction('APPROVE');

  const handleReject = () => {
    if (!penaltyToView || !rejectionReason.trim()) return;
    void handlePatchAction('REJECT', rejectionReason);
  };

  const handleReverse = () => {
    if (!penaltyToView || !reversalReason.trim()) return;
    void handlePatchAction('REVERSE', reversalReason);
  };

  const handleWaiveOff = () => {
    if (!penaltyToView) return;
    void handlePatchAction('WAIVE', waiveReason.trim() || 'Waived off by administrator');
  };

  const handleDispute = () => {
    if (!penaltyToView || !disputeNote.trim()) return;
    db.disputePenalty(penaltyToView.id, disputeNote);
    db.logAudit({
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      action: 'PENALTY_DISPUTED',
      entityType: 'Penalty',
      entityId: penaltyToView.id,
      details: `Mentor raised dispute on penalty ${penaltyToView.id}: ${disputeNote}`,
    });
    onSaved();
    onClose();
  };

  // Anti-self-approval rule check
  const isSubmitter = Boolean(penaltyToView && penaltyToView.createdBy === currentUser.id);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="lg"
      title={isViewing ? 'Penalty Details & Authorization' : 'Record Operational Penalty'}
      subtitle={
        isViewing
          ? `Record ID: ${penaltyToView?.id}`
          : 'Submit operational violation or deduction for administrative approval'
      }
      footer={
        <div className="flex items-center justify-between w-full">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>

          {!isViewing ? (
            <Button variant="primary" size="sm" isLoading={isSubmitting} onClick={handleSubmitNew}>
              Submit Penalty
            </Button>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              {/* Submit Draft */}
              {penaltyToView?.status === 'DRAFT' && (
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={isSubmitting}
                  onClick={() => void handlePatchAction('SUBMIT')}
                >
                  Submit Penalty
                </Button>
              )}

              {/* Mentor Dispute Action */}
              {isMentor && penaltyToView?.disputeStatus !== 'DISPUTED' && !showDisputeInput && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-amber-700 border-amber-300"
                  onClick={() => setShowDisputeInput(true)}
                >
                  Raise Dispute / Correction
                </Button>
              )}

              {/* Admin Waive Off Action */}
              {isAdmin &&
                penaltyToView &&
                !['APPLIED', 'WAIVED', 'REVERSED', 'REJECTED'].includes(penaltyToView.status) &&
                !showWaiveInput && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-sky-700 border-sky-300 hover:bg-sky-50"
                    onClick={() => {
                      setShowWaiveInput(true);
                      setShowRejectInput(false);
                      setShowReverseInput(false);
                    }}
                  >
                    Waive Off Penalty
                  </Button>
                )}

              {/* Admin Actions */}
              {isAdmin && penaltyToView?.status === 'SUBMITTED' && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-rose-600 border-rose-300 hover:bg-rose-50"
                    onClick={() => {
                      setShowRejectInput(!showRejectInput);
                      setShowWaiveInput(false);
                    }}
                  >
                    Reject
                  </Button>
                  <Button
                    variant="success"
                    size="sm"
                    isLoading={isSubmitting}
                    disabled={isSubmitter}
                    onClick={handleApprove}
                    title={isSubmitter ? 'Anti-self-approval rule: submitter cannot approve own penalty' : ''}
                  >
                    Approve Penalty
                  </Button>
                </>
              )}

              {/* Admin Reversal */}
              {isAdmin && (penaltyToView?.status === 'APPROVED' || penaltyToView?.status === 'APPLIED') && !showReverseInput && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-slate-600 hover:bg-slate-100"
                  onClick={() => {
                    setShowReverseInput(true);
                    setShowWaiveInput(false);
                  }}
                >
                  Reverse Penalty
                </Button>
              )}
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {errorMsg && (
          <Alert type="error" title="Action Prohibited" message={errorMsg} />
        )}

        {/* --- VIEW MODE --- */}
        {isViewing && penaltyToView && (
          <div className="space-y-4">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] text-slate-400 uppercase font-semibold">Mentor</p>
                  <p className="font-bold text-slate-900 text-sm">{penaltyToView.mentorName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-slate-400 uppercase font-semibold">Amount</p>
                  <p className="font-extrabold text-rose-600 text-lg">
                    {formatCurrency(penaltyToView.amount)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200">
                <div>
                  <p className="text-slate-400 font-medium">Category</p>
                  <p className="font-semibold text-slate-800">{penaltyToView.category.replace(/_/g, ' ')}</p>
                </div>
                <div>
                  <p className="text-slate-400 font-medium">Approval Status</p>
                  <Badge
                    variant={
                      penaltyToView.status === 'APPROVED' || penaltyToView.status === 'APPLIED'
                        ? 'success'
                        : penaltyToView.status === 'SUBMITTED'
                        ? 'warning'
                        : penaltyToView.status === 'WAIVED'
                        ? 'info'
                        : penaltyToView.status === 'REVERSED'
                        ? 'purple'
                        : 'danger'
                    }
                    size="sm"
                    dot
                  >
                    {penaltyToView.status}
                  </Badge>
                </div>
              </div>
            </div>

            {/* Mandatory Reason */}
            <div>
              <label className="font-bold text-slate-700 block mb-1">Reason for Penalty:</label>
              <div className="p-3 bg-white border border-slate-200 rounded-lg text-slate-800 text-xs leading-relaxed">
                {penaltyToView.reason}
              </div>
            </div>

            {/* Supporting Evidence */}
            {penaltyToView.evidenceNote && (
              <div>
                <label className="font-bold text-slate-700 block mb-1">Supporting Evidence / Notes:</label>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 text-xs">
                  {penaltyToView.evidenceNote}
                </div>
              </div>
            )}

            {/* Submitter & Approver Audit Info */}
            <div className="p-3 rounded-lg bg-slate-100/70 border border-slate-200 text-slate-500 space-y-1">
              <p>Submitted by: <strong>{penaltyToView.createdByName}</strong> on {formatDateTime(penaltyToView.createdAt)}</p>
              {penaltyToView.approvedByName && (
                <p>Approved by: <strong>{penaltyToView.approvedByName}</strong> on {formatDateTime(penaltyToView.approvedAt)}</p>
              )}
              {penaltyToView.reversedByName && (
                <p className="text-purple-700">Reversed by: <strong>{penaltyToView.reversedByName}</strong> ({penaltyToView.reversalReason})</p>
              )}
              {penaltyToView.status === 'WAIVED' && (
                <p className="text-sky-700">
                  Waived off by: <strong>{penaltyToView.waivedByName || penaltyToView.waivedBy || 'Administrator'}</strong>
                  {penaltyToView.waivedAt ? ` on ${formatDateTime(penaltyToView.waivedAt)}` : ''}
                  {penaltyToView.waiveReason ? ` — ${penaltyToView.waiveReason}` : ''}
                  {' '}(Excluded from payroll calculation)
                </p>
              )}
            </div>

            {/* Waive Off Input (Admin Only) */}
            {showWaiveInput && isAdmin && (
              <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl space-y-2">
                <label className="font-semibold text-sky-900 block">
                  Waive Off Penalty Reason (Excluded from Payroll):
                </label>
                <textarea
                  rows={2}
                  value={waiveReason}
                  onChange={(e) => setWaiveReason(e.target.value)}
                  placeholder="Optional reason for waiving off this penalty (e.g., approved exception, first-time grace)..."
                  className="w-full p-2 bg-white border border-sky-300 rounded-lg text-xs focus:ring-1 focus:ring-sky-500"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowWaiveInput(false)}>
                    Cancel
                  </Button>
                  <Button variant="primary" size="sm" isLoading={isSubmitting} onClick={handleWaiveOff}>
                    Confirm Waive Off
                  </Button>
                </div>
              </div>
            )}

            {/* Anti-self-approval Alert */}
            {isSubmitter && penaltyToView.status === 'SUBMITTED' && (
              <Alert
                type="warning"
                title="Anti-Self-Approval Enforcement"
                message="You originally submitted this penalty. System policy prohibits approving your own penalties. An independent administrator must review and approve it."
              />
            )}

            {/* Rejection Input */}
            {showRejectInput && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2">
                <label className="font-semibold text-rose-900 block">Mandatory Rejection Reason:</label>
                <textarea
                  rows={2}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Explain why this penalty is rejected..."
                  className="w-full p-2 bg-white border border-rose-300 rounded-lg text-xs focus:ring-1 focus:ring-rose-500"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowRejectInput(false)}>
                    Cancel
                  </Button>
                  <Button variant="danger" size="sm" onClick={handleReject} disabled={!rejectionReason.trim()}>
                    Confirm Rejection
                  </Button>
                </div>
              </div>
            )}

            {/* Reversal Input */}
            {showReverseInput && (
              <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl space-y-2">
                <label className="font-semibold text-purple-900 block">Authorized Reversal Rationale:</label>
                <textarea
                  rows={2}
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder="Explain why this approved penalty is being reversed..."
                  className="w-full p-2 bg-white border border-purple-300 rounded-lg text-xs focus:ring-1 focus:ring-purple-500"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowReverseInput(false)}>
                    Cancel
                  </Button>
                  <Button variant="primary" size="sm" onClick={handleReverse} disabled={!reversalReason.trim()}>
                    Confirm Reversal
                  </Button>
                </div>
              </div>
            )}

            {/* Mentor Dispute Input */}
            {showDisputeInput && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                <label className="font-semibold text-amber-900 block">Mentor Dispute Statement:</label>
                <textarea
                  rows={2}
                  value={disputeNote}
                  onChange={(e) => setDisputeNote(e.target.value)}
                  placeholder="Provide clarification or evidence for management review..."
                  className="w-full p-2 bg-white border border-amber-300 rounded-lg text-xs focus:ring-1 focus:ring-amber-500"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowDisputeInput(false)}>
                    Cancel
                  </Button>
                  <Button variant="primary" size="sm" onClick={handleDispute} disabled={!disputeNote.trim()}>
                    Submit Dispute
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- CREATE MODE --- */}
        {!isViewing && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Select Mentor *</label>
                <select
                  value={mentorId}
                  onChange={(e) => setMentorId(e.target.value)}
                  disabled={Boolean(initialMentorId)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                >
                  {mentors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.firstName} {m.lastName} ({m.branchName || 'Campus'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Branch Location *</label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Violation Category *</label>
                <select
                  value={selectedPolicyId || category}
                  onChange={(e) => {
                    const chosen = policies.find((p) => p.id === e.target.value || p.name === e.target.value);
                    if (chosen) {
                      setSelectedPolicyId(chosen.id);
                      setCategory(chosen.name);
                      setAmount(String(chosen.defaultAmount || chosen.rateValue || 0));
                    } else {
                      setSelectedPolicyId('');
                      setCategory(e.target.value as PenaltyCategory);
                    }
                  }}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                >
                  {policies.length === 0 ? (
                    <option value="">No active penalty policies configured</option>
                  ) : policies.map((policy) => (
                    <option key={policy.id} value={policy.id}>{policy.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Penalty Amount ({getCurrencySymbol()} {getSystemCurrency()}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Mandatory Incident Reason *</label>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="State specific policy violation, class ID, or timing details..."
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Supporting Evidence / Verification Note</label>
              <textarea
                rows={2}
                value={evidenceNote}
                onChange={(e) => setEvidenceNote(e.target.value)}
                placeholder="e.g. Reception logs timestamped at 15:20; parent confirmation attached..."
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
