import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { MaintenanceFrequency, MaintenanceTask, Technician } from '../../types';
import { getDaysUntilDate, getNextMaintenanceDueDate } from '../../utils/automation';

interface PreventiveMaintenancePanelProps {
    tasks: MaintenanceTask[];
    setTasks: (val: MaintenanceTask[] | ((prev: MaintenanceTask[]) => MaintenanceTask[])) => void;
    technicians?: Technician[];
    branches?: string[];
}

const ASSET_TYPES = ['Computer / Laptop', 'Printer', 'CCTV System', 'Server', 'Network / Router', 'UPS / Power'];
const FREQUENCIES: MaintenanceFrequency[] = ['Monthly', 'Quarterly', 'Half-Yearly', 'Yearly'];

const emptyForm = (): Omit<MaintenanceTask, 'id' | 'createdAt'> => {
    const nextMonth = new Date();
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    return {
        title: '',
        quantity: 1,
        assetType: 'Computer / Laptop',
        branch: '',
        frequency: 'Monthly',
        assignedTechId: '',
        nextDueDate: nextMonth.toISOString().split('T')[0],
        checklist: '',
        remindDaysBefore: 7,
        status: 'Scheduled',
    };
};

const PreventiveMaintenancePanel: React.FC<PreventiveMaintenancePanelProps> = ({
    tasks,
    setTasks,
    technicians = [],
    branches = [],
}) => {
    const [statusFilter, setStatusFilter] = useState<'all' | 'overdue' | 'due' | 'ok'>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState<Omit<MaintenanceTask, 'id' | 'createdAt'>>(emptyForm());
    const [isCustomAssetType, setIsCustomAssetType] = useState(false);
    const [customAssetType, setCustomAssetType] = useState('');
    const [toast, setToast] = useState<string | null>(null);

    const showToast = (msg: string) => {
        setToast(msg);
        setTimeout(() => setToast(null), 3200);
    };

    const summary = useMemo(() => {
        let overdue = 0;
        let dueSoon = 0;
        let scheduled = 0;
        tasks.forEach(t => {
            const days = getDaysUntilDate(t.nextDueDate);
            if (days < 0) overdue++;
            else if (days <= (t.remindDaysBefore || 7)) dueSoon++;
            else scheduled++;
        });
        return { overdue, dueSoon, scheduled, total: tasks.length };
    }, [tasks]);

    const filteredTasks = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return [...tasks]
            .filter(t => {
                const days = getDaysUntilDate(t.nextDueDate);
                if (statusFilter === 'overdue' && days >= 0) return false;
                if (statusFilter === 'due' && (days < 0 || days > (t.remindDaysBefore || 7))) return false;
                if (statusFilter === 'ok' && days <= (t.remindDaysBefore || 7)) return false;
                if (q) {
                    const hay = `${t.title} ${t.assetType} ${t.branch || ''} ${t.checklist || ''}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            })
            .sort((a, b) => getDaysUntilDate(a.nextDueDate) - getDaysUntilDate(b.nextDueDate));
    }, [tasks, statusFilter, searchQuery]);

    const openAdd = () => {
        setEditingId(null);
        setIsCustomAssetType(false);
        setCustomAssetType('');
        setForm(emptyForm());
        setIsModalOpen(true);
    };

    const openEdit = (t: MaintenanceTask) => {
        setEditingId(t.id);
        const isStandard = ASSET_TYPES.includes(t.assetType);
        setIsCustomAssetType(!isStandard);
        setCustomAssetType(isStandard ? '' : t.assetType || '');
        setForm({
            title: t.title,
            quantity: t.quantity || 1,
            assetType: t.assetType,
            branch: t.branch || '',
            frequency: t.frequency,
            assignedTechId: t.assignedTechId || '',
            nextDueDate: t.nextDueDate,
            lastCompletedDate: t.lastCompletedDate,
            checklist: t.checklist || '',
            remindDaysBefore: t.remindDaysBefore || 7,
            status: t.status,
        });
        setIsModalOpen(true);
    };

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        const finalAssetType = isCustomAssetType ? customAssetType.trim() : form.assetType;
        if (!finalAssetType) {
            alert('Please enter a custom asset type.');
            return;
        }
        if (!form.title.trim() || !form.nextDueDate) return;
        const payload = { ...form, assetType: finalAssetType };
        const nowIso = new Date().toISOString();
        if (editingId) {
            setTasks(prev => prev.map(t => (t.id === editingId ? { ...t, ...payload, updatedAt: nowIso } : t)));
            showToast('Maintenance schedule updated.');
        } else {
            setTasks(prev => [
                { id: `PM-${Date.now()}`, ...payload, createdAt: nowIso, updatedAt: nowIso },
                ...prev,
            ]);
            showToast('Preventive maintenance task added.');
        }
        setIsModalOpen(false);
    };

    const handleCompleteCycle = (task: MaintenanceTask) => {
        const today = new Date().toISOString().split('T')[0];
        const nextDue = getNextMaintenanceDueDate(today, task.frequency);
        if (!confirm(`Mark "${task.title}" completed today?\nNext ${task.frequency} due date will be set to ${nextDue}.`)) return;
        setTasks(prev =>
            prev.map(t =>
                t.id === task.id
                    ? { ...t, lastCompletedDate: today, nextDueDate: nextDue, status: 'Scheduled', updatedAt: new Date().toISOString() }
                    : t
            )
        );
        showToast(`Completed! Next due: ${nextDue}`);
    };

    const handleDelete = (task: MaintenanceTask) => {
        if (!confirm(`Delete "${task.title}"?`)) return;
        setTasks(prev => prev.filter(t => t.id !== task.id));
        showToast('Schedule deleted.');
    };

    const handleExportExcel = () => {
        const rows = filteredTasks.map(t => ({
            Title: t.title,
            Qty: t.quantity || 1,
            'Asset Type': t.assetType,
            Branch: t.branch || '',
            Frequency: t.frequency,
            'Assigned Tech': technicians.find(tc => tc.id === t.assignedTechId)?.name || 'Unassigned',
            'Last Completed': t.lastCompletedDate || '',
            'Next Due Date': t.nextDueDate,
            'Days Left': getDaysUntilDate(t.nextDueDate),
            Checklist: t.checklist || '',
        }));
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Maintenance Schedule');
        XLSX.writeFile(wb, `Vistaran_Preventive_Maintenance_${new Date().toISOString().split('T')[0]}.xlsx`);
    };

    const handleExportPdf = () => {
        const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
        const pageW = doc.internal.pageSize.getWidth();
        doc.setFillColor(11, 31, 58);
        doc.rect(0, 0, pageW, 56, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(16);
        doc.setFont('helvetica', 'bold');
        doc.text('VISTARAN HEALTH CARE SERVICES PVT LTD', 32, 26);
        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.text(`Preventive Maintenance Schedule Report  |  Generated: ${new Date().toLocaleString('en-IN')}`, 32, 43);

        let y = 80;
        doc.setFillColor(241, 245, 249);
        doc.rect(28, y - 14, pageW - 56, 22, 'F');
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'bold');
        [
            { label: 'Task Title', x: 34 },
            { label: 'Asset Type', x: 195 },
            { label: 'Branch', x: 315 },
            { label: 'Frequency', x: 420 },
            { label: 'Assigned Tech', x: 500 },
            { label: 'Next Due', x: 615 },
            { label: 'Status', x: 705 },
        ].forEach(c => doc.text(c.label, c.x, y));
        y += 18;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);

        filteredTasks.forEach((t, idx) => {
            if (y > doc.internal.pageSize.getHeight() - 40) {
                doc.addPage();
                y = 40;
            }
            if (idx % 2 === 1) {
                doc.setFillColor(248, 250, 252);
                doc.rect(28, y - 11, pageW - 56, 17, 'F');
            }
            const days = getDaysUntilDate(t.nextDueDate);
            const techName = technicians.find(tc => tc.id === t.assignedTechId)?.name || 'Unassigned';
            const statusText = days < 0 ? `Overdue (${Math.abs(days)}d)` : days === 0 ? 'Due Today' : `${days}d left`;
            doc.text(String(t.title || '').slice(0, 26) + ((t.quantity || 1) > 1 ? ` (x${t.quantity})` : ''), 34, y);
            doc.text(String(t.assetType || '').slice(0, 20), 195, y);
            doc.text(String(t.branch || '-').slice(0, 18), 315, y);
            doc.text(String(t.frequency || ''), 420, y);
            doc.text(String(techName).slice(0, 18), 500, y);
            doc.text(String(t.nextDueDate || '-'), 615, y);
            doc.text(statusText, 705, y);
            y += 18;
        });

        doc.setFont('helvetica', 'bold');
        doc.text(`Total Schedules: ${filteredTasks.length}`, 34, y + 14);
        doc.save(`Vistaran_Preventive_Maintenance_${new Date().toISOString().split('T')[0]}.pdf`);
    };

    const handleExportCsv = () => {
        const headers = ['Title', 'Qty', 'Asset Type', 'Branch', 'Frequency', 'Assigned Tech', 'Last Completed', 'Next Due Date', 'Days Left', 'Checklist'];
        const rows = filteredTasks.map(t => {
            const techName = technicians.find(tc => tc.id === t.assignedTechId)?.name || 'Unassigned';
            return [t.title, t.quantity || 1, t.assetType, t.branch || '', t.frequency, techName, t.lastCompletedDate || '', t.nextDueDate, getDaysUntilDate(t.nextDueDate), t.checklist || '']
                .map(v => `"${String(v).replace(/"/g, '""')}"`)
                .join(',');
        });
        const csv = [headers.join(','), ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Vistaran_Preventive_Maintenance_${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-6">
            {toast && (
                <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-5 py-3 rounded-2xl shadow-2xl border border-white/10 flex items-center gap-3 text-sm font-semibold">
                    <i className="fas fa-check-circle text-emerald-400"></i>
                    <span>{toast}</span>
                </div>
            )}

            <div className="rounded-2xl bg-gradient-to-r from-[#0B1F3A] via-[#102A4C] to-[#163A66] p-5 text-white shadow-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="flex items-start gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
                        <i className="fas fa-screwdriver-wrench text-xl text-emerald-300"></i>
                    </div>
                    <div>
                        <h3 className="text-lg font-black tracking-tight flex items-center gap-2">
                            Preventive Maintenance Schedule
                            {summary.overdue > 0 && (
                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500 text-white">
                                    {summary.overdue} Overdue
                                </span>
                            )}
                        </h3>
                        <p className="text-xs text-slate-300 mt-0.5">
                            Monthly / Quarterly / Yearly IT checkup schedule — complete mark karte hi next due date auto set ho jayegi.
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    <button onClick={handleExportExcel} className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm">
                        <i className="fas fa-file-excel"></i>
                        Excel
                    </button>
                    <button onClick={handleExportPdf} className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm">
                        <i className="fas fa-file-pdf"></i>
                        PDF
                    </button>
                    <button onClick={() => window.print()} className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5 border border-white/15">
                        <i className="fas fa-print"></i>
                        Print
                    </button>
                    <button onClick={handleExportCsv} className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5 border border-white/15">
                        <i className="fas fa-file-csv"></i>
                        CSV
                    </button>
                    <button onClick={openAdd} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 shadow-md">
                        <i className="fas fa-plus"></i>
                        Add Schedule
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-100 dark:border-slate-700 shadow-sm">
                    <p className="text-[11px] font-bold text-slate-500">Total Schedules</p>
                    <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{summary.total}</p>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-rose-100 dark:border-rose-900/40 shadow-sm">
                    <p className="text-[11px] font-bold text-rose-600">Overdue</p>
                    <p className="text-2xl font-black text-rose-600 mt-1">{summary.overdue}</p>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-amber-100 dark:border-amber-900/40 shadow-sm">
                    <p className="text-[11px] font-bold text-amber-600">Due Soon</p>
                    <p className="text-2xl font-black text-amber-600 mt-1">{summary.dueSoon}</p>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-emerald-100 dark:border-emerald-900/40 shadow-sm">
                    <p className="text-[11px] font-bold text-emerald-600">On Track</p>
                    <p className="text-2xl font-black text-emerald-600 mt-1">{summary.scheduled}</p>
                </div>
            </div>

            <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-100 dark:border-slate-700 shadow-sm flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
                <div className="flex flex-wrap gap-2">
                    {[
                        { key: 'all', label: `All (${summary.total})`, active: 'bg-slate-900 text-white dark:bg-blue-600' },
                        { key: 'overdue', label: `Overdue (${summary.overdue})`, active: 'bg-rose-600 text-white' },
                        { key: 'due', label: `Due Soon (${summary.dueSoon})`, active: 'bg-amber-500 text-white' },
                        { key: 'ok', label: `On Track (${summary.scheduled})`, active: 'bg-emerald-600 text-white' },
                    ].map(f => (
                        <button
                            key={f.key}
                            onClick={() => setStatusFilter(f.key as any)}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                                statusFilter === f.key ? f.active : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            {f.label}
                        </button>
                    ))}
                </div>
                <div className="relative w-full md:w-72">
                    <i className="fas fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search maintenance task or branch..."
                        className="w-full pl-9 pr-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/50 outline-none focus:ring-2 focus:ring-blue-500"
                    />
                </div>
            </div>

            <div className="printable-area bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                {filteredTasks.length === 0 ? (
                    <div className="py-16 px-6 text-center">
                        <div className="w-16 h-16 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-700 flex items-center justify-center mb-4">
                            <i className="fas fa-calendar-plus text-2xl text-slate-400"></i>
                        </div>
                        <h4 className="text-base font-black text-slate-800 dark:text-white">No maintenance schedules yet</h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                            Create monthly/quarterly checkup schedules for Computers, Printers, CCTV, Servers & Routers.
                        </p>
                        <button onClick={openAdd} className="mt-5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md inline-flex items-center gap-2">
                            <i className="fas fa-plus"></i>
                            Add First Schedule
                        </button>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-[#0B1F3A] text-white text-[11px] font-bold uppercase tracking-wider">
                                    <th className="py-3.5 px-4">Task & Asset Type</th>
                                    <th className="py-3.5 px-4">Branch</th>
                                    <th className="py-3.5 px-4">Frequency</th>
                                    <th className="py-3.5 px-4">Assigned Tech</th>
                                    <th className="py-3.5 px-4">Next Due</th>
                                    <th className="py-3.5 px-4 text-center">Status</th>
                                    <th className="py-3.5 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
                                {filteredTasks.map(task => {
                                    const days = getDaysUntilDate(task.nextDueDate);
                                    const techName = technicians.find(tc => tc.id === task.assignedTechId)?.name || 'Unassigned';
                                    const badgeClass =
                                        days < 0
                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                                            : days <= (task.remindDaysBefore || 7)
                                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300';
                                    const badgeLabel = days < 0 ? `Overdue (${Math.abs(days)}d)` : days === 0 ? 'Due Today' : `${days}d left`;

                                    return (
                                        <tr key={task.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition">
                                            <td className="py-3.5 px-4">
                                                <p className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5 flex-wrap">
                                                    <span>{task.title}</span>
                                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[10px] font-black text-slate-600 dark:text-slate-300">
                                                        Qty: {task.quantity || 1}
                                                    </span>
                                                </p>
                                                <p className="text-[11px] text-slate-500">{task.assetType}</p>
                                            </td>
                                            <td className="py-3.5 px-4 font-semibold text-slate-700 dark:text-slate-200">{task.branch || '—'}</td>
                                            <td className="py-3.5 px-4">
                                                <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 font-bold text-[11px]">
                                                    {task.frequency}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4 font-semibold text-slate-700 dark:text-slate-200">{techName}</td>
                                            <td className="py-3.5 px-4">
                                                <p className="font-bold text-slate-800 dark:text-white">{task.nextDueDate}</p>
                                                {task.lastCompletedDate && (
                                                    <p className="text-[10px] text-slate-400">Last: {task.lastCompletedDate}</p>
                                                )}
                                            </td>
                                            <td className="py-3.5 px-4 text-center">
                                                <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold ${badgeClass}`}>
                                                    {badgeLabel}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <div className="flex items-center justify-end gap-1.5">
                                                    <button
                                                        onClick={() => handleCompleteCycle(task)}
                                                        title="Mark Completed & Schedule Next Cycle"
                                                        className="px-2.5 h-8 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 font-bold text-[11px] flex items-center gap-1"
                                                    >
                                                        <i className="fas fa-check"></i>
                                                        Done
                                                    </button>
                                                    <button onClick={() => openEdit(task)} title="Edit" className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300 flex items-center justify-center">
                                                        <i className="fas fa-pen"></i>
                                                    </button>
                                                    <button onClick={() => handleDelete(task)} title="Delete" className="w-8 h-8 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400 flex items-center justify-center">
                                                        <i className="fas fa-trash"></i>
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {isModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-800 w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                        <div className="bg-[#0B1F3A] text-white px-6 py-4 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-black">{editingId ? 'Edit Maintenance Schedule' : 'Add Maintenance Schedule'}</h3>
                                <p className="text-[11px] text-slate-300">Auto-notifies Admin before the due date.</p>
                            </div>
                            <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <form onSubmit={handleSave} className="p-6 space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="sm:col-span-2">
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Task Title *</label>
                                    <input
                                        type="text"
                                        required
                                        value={form.title}
                                        onChange={e => setForm({ ...form, title: e.target.value })}
                                        placeholder="e.g., Monthly Antivirus & Disk Cleanup"
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Asset Type</label>
                                    <select
                                        value={isCustomAssetType ? '__OTHER__' : form.assetType}
                                        onChange={e => {
                                            if (e.target.value === '__OTHER__') {
                                                setIsCustomAssetType(true);
                                            } else {
                                                setIsCustomAssetType(false);
                                                setForm({ ...form, assetType: e.target.value });
                                            }
                                        }}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        {ASSET_TYPES.map(t => (
                                            <option key={t} value={t}>{t}</option>
                                        ))}
                                        <option value="__OTHER__">Other (Custom)</option>
                                    </select>
                                    {isCustomAssetType && (
                                        <input
                                            type="text"
                                            required
                                            value={customAssetType}
                                            onChange={e => setCustomAssetType(e.target.value)}
                                            placeholder="Enter custom asset type (e.g., Biometric, AC)"
                                            className="mt-2 w-full p-2.5 text-sm rounded-xl border border-blue-300 dark:border-blue-500 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    )}
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Quantity (QTY) *</label>
                                    <input
                                        type="number"
                                        min={1}
                                        required
                                        value={form.quantity || 1}
                                        onChange={e => setForm({ ...form, quantity: Math.max(1, Number(e.target.value) || 1) })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Frequency</label>
                                    <select
                                        value={form.frequency}
                                        onChange={e => setForm({ ...form, frequency: e.target.value as MaintenanceFrequency })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        {FREQUENCIES.map(f => (
                                            <option key={f} value={f}>{f}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Branch</label>
                                    <input
                                        type="text"
                                        list="pm-branch-list"
                                        value={form.branch}
                                        onChange={e => setForm({ ...form, branch: e.target.value })}
                                        placeholder="e.g., Head Office"
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                    <datalist id="pm-branch-list">
                                        {branches.map(b => (
                                            <option key={b} value={b} />
                                        ))}
                                    </datalist>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Assigned Technician</label>
                                    <select
                                        value={form.assignedTechId}
                                        onChange={e => setForm({ ...form, assignedTechId: e.target.value })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        <option value="">Unassigned</option>
                                        {technicians.map(tc => (
                                            <option key={tc.id} value={tc.id}>{tc.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Next Due Date *</label>
                                    <input
                                        type="date"
                                        required
                                        value={form.nextDueDate}
                                        onChange={e => setForm({ ...form, nextDueDate: e.target.value })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Alert Before (Days)</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={60}
                                        value={form.remindDaysBefore}
                                        onChange={e => setForm({ ...form, remindDaysBefore: Number(e.target.value) || 7 })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Checklist / Notes</label>
                                <textarea
                                    rows={2}
                                    value={form.checklist}
                                    onChange={e => setForm({ ...form, checklist: e.target.value })}
                                    placeholder="e.g., Check dust, backup, cables, updates..."
                                    className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>
                            <div className="flex justify-end gap-2 pt-2">
                                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs">
                                    Cancel
                                </button>
                                <button type="submit" className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md">
                                    {editingId ? 'Save Changes' : 'Add Schedule'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PreventiveMaintenancePanel;
