'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '../../../components/layout/AppShell';
import { Button } from '../../../components/ui/Button';
import { Card, CardContent, CardHeader } from '../../../components/ui/Card';
import { Modal } from '../../../components/ui/Modal';
import { Alert } from '../../../components/ui/Alert';
import {
  Table,
  TableBody,
  TableCell,
  TableEmptyState,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../components/ui/Table';
import { Badge } from '../../../components/ui/Badge';
import { PenaltyModal } from '../../../components/payroll/PenaltyModal';
import { useAuth } from '../../../lib/auth/AuthContext';
import { Penalty, PenaltyStatus } from '../../../lib/types/payroll';
import { formatCurrency, formatDate } from '../../../lib/utils/formatters';
import {
  Ban,
  Calendar,
  Eye,
  Filter,
  Plus,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';

function getCurrentMonthValue(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getStatusBadgeVariant(
  status: PenaltyStatus
): 'success' | 'warning' | 'danger' | 'info' | 'purple' | 'neutral' {
  switch (status) {
    case 'APPROVED':
    case 'APPLIED':
      return 'success';
    case 'SUBMITTED':
      return 'warning';
    case 'WAIVED':
      return 'info';
    case 'REVERSED':
      return 'purple';
    case 'REJECTED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export default function SubmitPenaltiesPage() {
  const { isAdmin } = useAuth();
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [penalties, setPenalties] = useState<Penalty[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [mentorFilter, setMentorFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  // Modals & Action Feedback
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedPenalty, setSelectedPenalty] = useState<Penalty | null>(null);
  const [waiveTarget, setWaiveTarget] = useState<Penalty | null>(null);
  const [waiveReason, setWaiveReason] = useState('');
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const refresh = useCallback(async () => {
    if (!showAllMonths && !selectedMonth) return;
    setIsLoading(true);
    try {
      const url = showAllMonths
        ? '/api/penalties'
        : `/api/penalties?month=${encodeURIComponent(selectedMonth)}`;
      const response = await fetch(url);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load penalties.');
      setPenalties(Array.isArray(result) ? result : []);
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to load penalties.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [selectedMonth, showAllMonths]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSelectedMonth((prev) => prev || getCurrentMonthValue());
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const mentorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of penalties) {
      if (p.mentorId && p.mentorName) {
        map.set(p.mentorId, p.mentorName);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [penalties]);

  const categoryOptions = useMemo(() => {
    return Array.from(new Set(penalties.map((p) => p.category))).sort();
  }, [penalties]);

  const filteredPenalties = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return penalties.filter((p) => {
      if (mentorFilter !== 'ALL' && p.mentorId !== mentorFilter) return false;
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (q) {
        const hay = `${p.mentorName} ${p.branchName || ''} ${p.category} ${p.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [penalties, mentorFilter, statusFilter, categoryFilter, searchTerm]);

  const stats = useMemo(() => {
    const totalCount = filteredPenalties.length;
    const submittedCount = filteredPenalties.filter((p) => p.status === 'SUBMITTED').length;
    const waivedCount = filteredPenalties.filter((p) => p.status === 'WAIVED').length;
    const activeDeductionTotal = filteredPenalties
      .filter((p) => p.status === 'APPROVED' || p.status === 'APPLIED')
      .reduce((sum, p) => sum + p.amount, 0);
    return { totalCount, submittedCount, waivedCount, activeDeductionTotal };
  }, [filteredPenalties]);

  const handleSubmitDraft = async (penalty: Penalty) => {
    setIsActionLoading(true);
    setNotice(null);
    try {
      const response = await fetch('/api/penalties', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: penalty.id, action: 'SUBMIT' }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to submit penalty.');
      setNotice({ type: 'success', message: `Submitted penalty for ${penalty.mentorName}.` });
      await refresh();
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to submit penalty.',
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleConfirmWaiveOff = async () => {
    if (!waiveTarget) return;
    setIsActionLoading(true);
    setNotice(null);
    try {
      const response = await fetch('/api/penalties', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: waiveTarget.id,
          action: 'WAIVE',
          reason: waiveReason.trim() || 'Waived off by administrator',
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to waive off penalty.');
      setNotice({
        type: 'success',
        message: `Penalty for ${waiveTarget.mentorName} waived off. It will remain visible in records and be excluded from payroll calculation.`,
      });
      setWaiveTarget(null);
      setWaiveReason('');
      await refresh();
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to waive off penalty.',
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  const openAddModal = () => {
    setSelectedPenalty(null);
    setModalOpen(true);
  };

  const openViewModal = (penalty: Penalty) => {
    setSelectedPenalty(penalty);
    setModalOpen(true);
  };

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-rose-100 text-rose-700">
                <ShieldAlert className="w-5 h-5" />
              </span>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Submit Penalties</h1>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Select a month to review mentor penalties, add or submit operational violations, view details, and (Admin only) waive off penalties so they are excluded from payroll calculation.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={openAddModal}
            >
              Add / Submit Penalty
            </Button>
          </div>
        </div>

        {notice && (
          <Alert
            type={notice.type}
            title={notice.type === 'success' ? 'Updated' : 'Error'}
            message={notice.message}
          />
        )}

        {/* Step 1: Month Selection & KPI Strip */}
        <Card className="border-indigo-100">
          <CardHeader
            title="1. Select Month & Filter Penalties"
            subtitle="Defaults to the current active month. Waived penalties stay visible here but are excluded from payroll."
          />
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                  Month
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="month"
                    value={selectedMonth}
                    disabled={showAllMonths}
                    onChange={(e) => setSelectedMonth(e.target.value || getCurrentMonthValue())}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAllMonths((prev) => !prev)}
                    className={`px-2.5 py-2 rounded-lg border text-[11px] font-semibold shrink-0 transition-colors ${
                      showAllMonths
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {showAllMonths ? 'All' : 'Current'}
                  </button>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1 flex items-center gap-1">
                  <Search className="w-3.5 h-3.5 text-slate-400" />
                  Search
                </label>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search mentor, reason..."
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1 flex items-center gap-1">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  Mentor
                </label>
                <select
                  value={mentorFilter}
                  onChange={(e) => setMentorFilter(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                >
                  <option value="ALL">All Mentors</option>
                  {mentorOptions.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Status</label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="SUBMITTED">SUBMITTED</option>
                  <option value="APPROVED">APPROVED</option>
                  <option value="WAIVED">WAIVED (Excluded)</option>
                  <option value="APPLIED">APPLIED</option>
                  <option value="REJECTED">REJECTED</option>
                  <option value="REVERSED">REVERSED</option>
                  <option value="DRAFT">DRAFT</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Category</label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                >
                  <option value="ALL">All Categories</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[10px] font-semibold text-slate-500 uppercase">Mentors / Records</p>
                <p className="text-lg font-extrabold text-slate-900 mt-0.5">{stats.totalCount}</p>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                <p className="text-[10px] font-semibold text-amber-700 uppercase">Pending Review</p>
                <p className="text-lg font-extrabold text-amber-800 mt-0.5">{stats.submittedCount}</p>
              </div>
              <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200">
                <p className="text-[10px] font-semibold text-sky-700 uppercase">Waived Off</p>
                <p className="text-lg font-extrabold text-sky-800 mt-0.5">{stats.waivedCount}</p>
              </div>
              <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200">
                <p className="text-[10px] font-semibold text-rose-700 uppercase">Payroll Deduction Total</p>
                <p className="text-lg font-extrabold text-rose-700 mt-0.5">
                  {formatCurrency(stats.activeDeductionTotal)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Step 2: Mentor Penalties Table */}
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mentor</TableHead>
                <TableHead>Violation Category</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-xs text-slate-500">
                    Loading penalties...
                  </TableCell>
                </TableRow>
              ) : filteredPenalties.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7}>
                    <TableEmptyState
                      title="No penalties found"
                      description={
                        showAllMonths
                          ? 'No penalties match the active filters.'
                          : `No penalties recorded for ${selectedMonth}.`
                      }
                    />
                  </TableCell>
                </TableRow>
              ) : (
                filteredPenalties.map((penalty) => {
                  const isWaived = penalty.status === 'WAIVED';
                  const canWaive =
                    isAdmin &&
                    !['APPLIED', 'WAIVED', 'REVERSED', 'REJECTED'].includes(penalty.status);

                  return (
                    <TableRow key={penalty.id} className="hover:bg-slate-50/70">
                      <TableCell className="font-semibold text-slate-900">
                        <p>{penalty.mentorName}</p>
                        {penalty.branchName && (
                          <p className="text-[11px] font-normal text-slate-400">
                            {penalty.branchName}
                          </p>
                        )}
                      </TableCell>

                      <TableCell>
                        <Badge variant="neutral" size="sm">
                          {penalty.category.replace(/_/g, ' ')}
                        </Badge>
                      </TableCell>

                      <TableCell className="text-xs text-slate-600 max-w-xs truncate">
                        {penalty.reason}
                      </TableCell>

                      <TableCell>
                        <span
                          className={`font-semibold ${
                            isWaived ? 'line-through text-slate-400' : 'text-rose-600'
                          }`}
                        >
                          -{formatCurrency(penalty.amount)}
                        </span>
                        {isWaived && (
                          <span className="block text-[10px] text-sky-700 font-medium">
                            Excluded from payroll
                          </span>
                        )}
                      </TableCell>

                      <TableCell>
                        <Badge variant={getStatusBadgeVariant(penalty.status)} size="sm" dot>
                          {penalty.status}
                        </Badge>
                      </TableCell>

                      <TableCell className="text-xs text-slate-500">
                        {formatDate(penalty.createdAt)}
                      </TableCell>

                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<Eye className="w-3.5 h-3.5" />}
                            onClick={() => openViewModal(penalty)}
                          >
                            View
                          </Button>

                          {penalty.status === 'DRAFT' && (
                            <Button
                              variant="primary"
                              size="sm"
                              isLoading={isActionLoading}
                              leftIcon={<Send className="w-3.5 h-3.5" />}
                              onClick={() => void handleSubmitDraft(penalty)}
                            >
                              Submit
                            </Button>
                          )}

                          {canWaive && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-sky-700 border-sky-300 hover:bg-sky-50"
                              leftIcon={<Ban className="w-3.5 h-3.5" />}
                              onClick={() => {
                                setWaiveTarget(penalty);
                                setWaiveReason('');
                              }}
                            >
                              Waive Off
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </Card>

        {/* Add / View / Admin Waive Modal */}
        <PenaltyModal
          isOpen={modalOpen}
          onClose={() => {
            setModalOpen(false);
            setSelectedPenalty(null);
          }}
          penaltyToView={selectedPenalty}
          onSaved={() => void refresh()}
        />

        {/* Quick Admin Waive Off Modal */}
        <Modal
          isOpen={Boolean(waiveTarget)}
          onClose={() => {
            setWaiveTarget(null);
            setWaiveReason('');
          }}
          maxWidth="md"
          title="Waive Off Penalty (Admin Only)"
          subtitle={
            waiveTarget
              ? `${waiveTarget.mentorName} • ${formatCurrency(waiveTarget.amount)}`
              : undefined
          }
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setWaiveTarget(null);
                  setWaiveReason('');
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isActionLoading}
                onClick={() => void handleConfirmWaiveOff()}
              >
                Confirm Waive Off
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-sky-900">
              Waiving off this penalty keeps it visible in the audit log and penalties table with status <strong>WAIVED</strong>, and excludes it from payroll calculation.
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Waive Off Reason (Optional)
              </label>
              <textarea
                rows={3}
                value={waiveReason}
                onChange={(e) => setWaiveReason(e.target.value)}
                placeholder="Enter reason for waiving off this penalty..."
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:border-sky-500 outline-none"
              />
            </div>
          </div>
        </Modal>
      </div>
    </AppShell>
  );
}
