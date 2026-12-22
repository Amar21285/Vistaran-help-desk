
import React, { useState, useMemo } from 'react';
import { User, Role, Technician, AttendanceStatus, Ticket, TicketStatus, InventoryItem, ReceivingChallan, Invoice, Vendor, PurchaseOrder, PurchaseOrderStatus, InternetVendor, AttendanceRecord, ReimbursementRequest, AssetStatus, AmcWarrantyReminder, AppNotification, MaintenanceTask } from '../types';
import { jsPDF } from 'jspdf';
import { getBranchOptions, getItemBranchLocation, matchesBranchFilter, sanitizeFilenamePart } from '../utils/branchUtils';
import AnalyticsOverview from './analytics/AnalyticsOverview';
import AmcWarrantyPanel from './analytics/AmcWarrantyPanel';
import PreventiveMaintenancePanel from './analytics/PreventiveMaintenancePanel';
import { getAmcStatus } from '../utils/amcReminders';
import { getDaysUntilDate } from '../utils/automation';

interface ReportsProps {
    tickets: Ticket[];
    users: User[];
    departments: string[];
    inventory?: InventoryItem[];
    vendors?: Vendor[];
    challans?: ReceivingChallan[];
    invoices?: Invoice[];
    technicians?: Technician[];
    purchaseOrders?: PurchaseOrder[];
    attendance?: AttendanceRecord[];
    reimbursements?: ReimbursementRequest[];
    internetVendors?: InternetVendor[];
    amcReminders?: AmcWarrantyReminder[];
    setAmcReminders?: (val: AmcWarrantyReminder[] | ((prev: AmcWarrantyReminder[]) => AmcWarrantyReminder[])) => void;
    notifications?: AppNotification[];
    onNotifyAdmin?: (newNotifications: AppNotification[]) => void;
    maintenanceTasks?: MaintenanceTask[];
    setMaintenanceTasks?: (val: MaintenanceTask[] | ((prev: MaintenanceTask[]) => MaintenanceTask[])) => void;
}

type ReportTab = 'tickets' | 'attendance' | 'lowStock' | 'inventory' | 'vendors' | 'receiving' | 'outward' | 'purchase-orders' | 'petty-cash' | 'internet' | 'automation';

const MetricCard: React.FC<{ title: string; value: string | number; iconClass: string; colorClass: string }> = ({ title, value, iconClass, colorClass }) => (
    <div className="bg-white dark:bg-slate-800 p-5 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 flex items-center space-x-4 transition hover:-translate-y-1 hover:shadow-md">
        <div className={`text-2xl ${colorClass} bg-opacity-10 p-4 rounded-full`}>
            <i className={iconClass}></i>
        </div>
        <div>
            <p className="text-2xl font-black text-slate-800 dark:text-slate-100">{value}</p>
            <p className="text-slate-500 dark:text-slate-400 text-[10px] font-black uppercase tracking-wider">{title}</p>
        </div>
    </div>
);

const Reports: React.FC<ReportsProps> = ({ 
    tickets: allTickets = [], users = [], departments = [], 
    inventory = [], vendors = [], challans = [], 
    invoices = [], technicians = [], purchaseOrders = [],
    attendance: allAttendance = [],
    reimbursements: allPettyCash = [],
    internetVendors: allInternet = [],
    amcReminders = [],
    setAmcReminders,
    notifications = [],
    onNotifyAdmin,
    maintenanceTasks = [],
    setMaintenanceTasks
}) => {
    const [sectionView, setSectionView] = useState<'analytics' | 'amc' | 'maintenance' | 'detailed'>('analytics');
    const [localMaintenance, setLocalMaintenance] = useState<MaintenanceTask[]>(maintenanceTasks);
    const activeMaintenance = setMaintenanceTasks ? maintenanceTasks : localMaintenance;
    const handleSetMaintenance = setMaintenanceTasks || setLocalMaintenance;
    const maintenanceAlertCount = useMemo(
        () => activeMaintenance.filter(t => getDaysUntilDate(t.nextDueDate) <= (t.remindDaysBefore || 7)).length,
        [activeMaintenance]
    );
    const [localAmcReminders, setLocalAmcReminders] = useState<AmcWarrantyReminder[]>(amcReminders);
    const activeAmcReminders = setAmcReminders ? amcReminders : localAmcReminders;
    const handleSetAmcReminders = setAmcReminders || setLocalAmcReminders;
    const amcAlertCount = useMemo(
        () => activeAmcReminders.filter(r => {
            const st = getAmcStatus(r);
            return st === 'expired' || st === 'critical' || st === 'warning';
        }).length,
        [activeAmcReminders]
    );
    const amcBranches = useMemo(
        () => Array.from(new Set(inventory.map(i => getItemBranchLocation(i)).filter(Boolean))),
        [inventory]
    );
    
    const [activeTab, setActiveTab] = useState<ReportTab>('inventory');
    const [automationSettings, setAutomationSettings] = useState({
        enabled: false,
        time: '20:00',
        recipients: ['itsupport@vistaran.in']
    });
    const [isSavingSettings, setIsSavingSettings] = useState(false);
    const [dsrLogs, setDsrLogs] = useState<any[]>([]);

    const fetchDsrLogs = () => {
        fetch('/api/admin/dsr-logs')
            .then(res => res.json())
            .then(data => {
                if (Array.isArray(data)) setDsrLogs(data);
            })
            .catch(err => console.error('Failed to fetch DSR logs:', err));
    };

    React.useEffect(() => {
        fetch('/api/admin/report-settings')
            .then(res => res.json())
            .then(data => {
                if (data && Object.keys(data).length > 0) {
                    setAutomationSettings(prev => ({ ...prev, ...data }));
                }
            })
            .catch(err => console.error('Failed to fetch report settings:', err));
    }, []);

    React.useEffect(() => {
        if (activeTab === 'automation') {
            fetchDsrLogs();
        }
    }, [activeTab]);

    const saveAutomationSettings = async () => {
        setIsSavingSettings(true);
        try {
            const res = await fetch('/api/admin/report-settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(automationSettings)
            });
            if (res.ok) {
                alert('DSR Automation settings saved successfully!');
            }
        } catch (err) {
            alert('Failed to save settings');
        } finally {
            setIsSavingSettings(false);
        }
    };

    const triggerManualReport = async () => {
        if (!confirm('Are you sure you want to generate and email the Daily Status Report now?')) return;
        setIsExporting(true);
        try {
            const res = await fetch('/api/admin/trigger-report', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    recipients: automationSettings.recipients,
                    startDate,
                    endDate
                })
            });
            const data = await res.json();
                if (data.success) {
                    const stats = data.stats || {};
                    const msg = data.simulated 
                        ? `DSR generated locally but EMAIL SKIPPED (No SMTP Config).\n\nDetails:\n- Tickets: ${stats.ticketsToday}\n- Attendance: ${stats.attendanceToday}\n- Low Stock: ${stats.lowStockCount}\n\nFiles saved in data/reports/`
                        : `DSR sent successfully to ${automationSettings.recipients.join(', ')}.\n\nStats:\n- Tickets: ${stats.ticketsToday}\n- Attendance: ${stats.attendanceToday}\n- Low Stock: ${stats.lowStockCount}`;
                    alert(msg);
                    fetchDsrLogs();
                } else {
                alert(`Failed: ${data.error}`);
            }
        } catch (err) {
            alert('Error triggering report. Check server logs.');
        } finally {
            setIsExporting(false);
        }
    };
    const [deptFilter, setDeptFilter] = useState('all');
    const [branchFilter, setBranchFilter] = useState('all');
    const [assetStatusFilter, setAssetStatusFilter] = useState('all');

    const branchOptions = useMemo(() => getBranchOptions(inventory), [inventory]);
    const selectedBranchLabel = useMemo(() => {
        return branchOptions.find(b => b.key === branchFilter)?.label || '';
    }, [branchOptions, branchFilter]);
    
    const [startDate, setStartDate] = useState(() => {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        return d.toISOString().split('T')[0];
    });
    const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);

    const [isExporting, setIsExporting] = useState(false);

    const setQuickRange = (days: number | 'ytd') => {
        const end = new Date();
        const start = new Date();
        if (days === 'ytd') {
            start.setMonth(0, 1);
        } else {
            start.setDate(end.getDate() - days);
        }
        setStartDate(start.toISOString().split('T')[0]);
        setEndDate(end.toISOString().split('T')[0]);
    };

    const filteredTickets = useMemo(() => {
        return allTickets.filter(t => {
            const date = t.dateCreated.split('T')[0];
            const matchesDate = date >= startDate && date <= endDate;
            const matchesDept = deptFilter === 'all' || t.department === deptFilter;
            return matchesDate && matchesDept;
        });
    }, [allTickets, startDate, endDate, deptFilter]);

    const filteredPettyCash = useMemo(() => {
        return allPettyCash.filter(r => {
            const date = r.date.split('T')[0];
            const matchesDate = date >= startDate && date <= endDate;
            const staff = users.find(u => u.id === r.userId);
            const matchesDept = deptFilter === 'all' || (staff && staff.department === deptFilter);
            return matchesDate && matchesDept;
        });
    }, [allPettyCash, startDate, endDate, deptFilter, users]);

    const filteredInventory = useMemo(() => {
        return inventory.filter(i => {
            const matchesDept = deptFilter === 'all' ||
                i.location?.toLowerCase().includes(deptFilter.toLowerCase()) ||
                i.category.toLowerCase() === deptFilter.toLowerCase() ||
                i.assignedToDept === deptFilter;
            const matchesBranch = matchesBranchFilter(i, branchFilter);
            const currentStatus = i.assetStatus || AssetStatus.SPARE;
            const matchesStatus = assetStatusFilter === 'all' || currentStatus === assetStatusFilter;
            return matchesDept && matchesBranch && matchesStatus;
        });
    }, [inventory, deptFilter, branchFilter, assetStatusFilter]);

    const filteredSoldValue = useMemo(() => {
        return filteredInventory.reduce((acc, i) => {
            if (i.assetStatus === AssetStatus.SOLD && i.salePrice !== undefined) {
                return acc + (Number(i.salePrice) || 0);
            }
            return acc;
        }, 0);
    }, [filteredInventory]);

    const filteredLowStock = useMemo(() => {
        return inventory.filter(i =>
            (Number(i.quantity) || 0) <= (Number(i.minStock) || 0) &&
            matchesBranchFilter(i, branchFilter)
        );
    }, [inventory, branchFilter]);

    const filteredAttendance = useMemo(() => {
        return allAttendance.filter(r => {
            const matchesDate = r.date >= startDate && r.date <= endDate;
            // ONLY STAFF IN ATTENDANCE
            const staffMember = users.find(u => u.id === r.userId);
            const isStaff = staffMember?.role === Role.STAFF;
            const matchesDept = deptFilter === 'all' || staffMember?.department === deptFilter;
            return isStaff && matchesDate && matchesDept;
        });
    }, [allAttendance, startDate, endDate, deptFilter, users]);

    const filteredInternet = useMemo(() => {
        return allInternet.filter(v => {
            return v.startDate <= endDate && v.expiryDate >= startDate;
        });
    }, [allInternet, startDate, endDate]);

    const filteredLogistics = useMemo(() => {
        if (activeTab === 'receiving') return challans.filter(c => c.dateReceived.split('T')[0] >= startDate && c.dateReceived.split('T')[0] <= endDate);
        if (activeTab === 'outward') return invoices.filter(i => i.dateIssued.split('T')[0] >= startDate && i.dateIssued.split('T')[0] <= endDate);
        if (activeTab === 'purchase-orders') return purchaseOrders.filter(p => p.dateCreated.split('T')[0] >= startDate && p.dateCreated.split('T')[0] <= endDate);
        return [];
    }, [activeTab, challans, invoices, purchaseOrders, startDate, endDate]);

    const currentMetrics = useMemo(() => {
        switch(activeTab) {
            case 'tickets': return { total: filteredTickets.length, label: 'Tickets', secondary: filteredTickets.filter(t => t.status === TicketStatus.RESOLVED).length, sLabel: 'Resolved' };
            case 'inventory': return {
                total: filteredInventory.length,
                label: 'Assets',
                secondary: filteredInventory.reduce((acc, i) => acc + (Number(i.quantity) || 0), 0),
                sLabel: 'Total Units',
                additional: filteredSoldValue > 0 ? `₹${filteredSoldValue.toLocaleString('en-IN')}` : undefined,
                aLabel: 'Total Sale Value'
            };
            case 'lowStock': return { total: filteredLowStock.length, label: 'Critical', secondary: filteredInventory.length, sLabel: 'SKU Count' };
            case 'vendors': return { total: vendors.length, label: 'Entities', secondary: vendors.filter(v => !!v.gstin).length, sLabel: 'GST Registered' };
            case 'attendance': return { total: filteredAttendance.length, label: 'Punches', secondary: filteredAttendance.filter(r => r.status === AttendanceStatus.PRESENT).length, sLabel: 'Present' };
            case 'petty-cash': return { total: filteredPettyCash.length, label: 'Claims', secondary: `₹${filteredPettyCash.reduce((acc, r) => acc + (parseFloat(String(r.amount).replace(/,/g, '')) || 0), 0).toLocaleString()}`, sLabel: 'Expenditure' };
            case 'internet': return { total: filteredInternet.length, label: 'Links', secondary: `₹${filteredInternet.reduce((acc, v) => acc + (parseFloat(String(v.amount).replace(/,/g, '')) || 0), 0).toLocaleString()}`, sLabel: 'Sub Cost' };
            case 'receiving': return { total: filteredLogistics.length, label: 'Challans', secondary: (filteredLogistics as ReceivingChallan[]).reduce((acc, c) => acc + (c.items?.length || 0), 0), sLabel: 'Inward Count' };
            case 'outward': return { total: filteredLogistics.length, label: 'Invoices', secondary: (filteredLogistics as Invoice[]).reduce((acc, i) => acc + (i.items?.length || 0), 0), sLabel: 'Outward Count' };
            case 'purchase-orders': return { total: filteredLogistics.length, label: 'POs', secondary: (filteredLogistics as PurchaseOrder[]).filter(p => p.status === PurchaseOrderStatus.FULFILLED).length, sLabel: 'Completed' };
            case 'automation': return { 
                total: filteredTickets.length, 
                label: 'Tickets Today', 
                secondary: filteredAttendance.length, 
                sLabel: 'Punches Today',
                additional: inventory.filter(p => (Number(p.quantity) || 0) <= (Number(p.minStock) || 0)).length,
                aLabel: 'Critical Assets'
            };
            default: return { total: 0, label: 'Entries', secondary: 0, sLabel: 'Metric' };
        }
    }, [activeTab, filteredTickets, filteredInventory, filteredLowStock, filteredAttendance, filteredPettyCash, filteredInternet, filteredLogistics, inventory, vendors]);

    const handleExport = async (format: 'pdf' | 'csv') => {
        const isBranchScopedTab = activeTab === 'inventory' || activeTab === 'lowStock';
        const branchFileSuffix = isBranchScopedTab && branchFilter !== 'all' && selectedBranchLabel
            ? `_${sanitizeFilenamePart(selectedBranchLabel)}`
            : '';

        if (format === 'csv') {
            const headers: string[] = ['S/N', 'Reference / ID', 'Core Content', 'QTY / Units', 'Date Stamp', 'Status'];
            let rows: (string | number)[][] = [];
            
            switch(activeTab) {
                case 'inventory':
                    headers.push(
                        'Category', 'Brand', 'Serial Number', 'IMEI', 'RAM', 'Storage', 'Processor', 'OS', 
                        'Screen Size', 'Resolution', 'Refresh Rate', 'Ports', 'Technology', 'Color Type', 
                        'Duplex', 'Capacity', 'Battery', 'Backup Time', 'Lens Type', 'Port Count', 'Speed', 'Managed',
                        'Purchase Date', 'Purchase Cost', 'Warranty Start', 'Warranty End', 'AMC Active', 
                        'Location', 'Min Stock', 'Unit', 'Asset Status', 'Sale Price (INR)', 'Sale Date', 'Sold To', 'Sale Remarks', 'Assigned To', 'Assigned Dept', 'Allocation Date'
                    );
                    rows = filteredInventory.map((i, idx) => {
                        const custodian = users.find(u => u.id === i.assignedToUserId);
                        return [
                            idx + 1, 
                            i.id, 
                            i.name, 
                            `${i.quantity} ${i.unit || 'Nos'}`, 
                            i.lastUpdated.split('T')[0], 
                            i.assetStatus || 'Spare',
                            i.category,
                            i.brand || 'N/A',
                            i.serialNumber || 'N/A',
                            i.imei || 'N/A',
                            i.ram || 'N/A',
                            i.storage || 'N/A',
                            i.processor || 'N/A',
                            i.os || 'N/A',
                            i.screenSize || 'N/A',
                            i.resolution || 'N/A',
                            i.refreshRate || 'N/A',
                            i.ports || 'N/A',
                            i.technology || 'N/A',
                            i.colorType || 'N/A',
                            i.duplexSupport || 'N/A',
                            i.capacity || 'N/A',
                            i.batteryType || 'N/A',
                            i.backupTime || 'N/A',
                            i.lensType || 'N/A',
                            i.portCount || 'N/A',
                            i.speed || 'N/A',
                            i.isManaged || 'N/A',
                            i.purchaseDate || 'N/A',
                            i.purchaseCost || 0,
                            i.warrantyStart || 'N/A',
                            i.warrantyEnd || 'N/A',
                            i.amcStatus ? 'YES' : 'NO',
                            i.location || 'N/A',
                            i.minStock || 0,
                            i.unit || 'pcs',
                            i.assetStatus || 'Spare',
                            i.salePrice !== undefined ? i.salePrice : '',
                            i.saleDate || '',
                            i.soldTo || '',
                            i.saleRemarks || '',
                            custodian?.name || 'N/A',
                            i.assignedToDept || 'N/A',
                            i.allocationDate || 'N/A'
                        ];
                    });
                    break;
                case 'lowStock':
                    headers.push('Location / Branch', 'Min Stock', 'Asset Status');
                    rows = filteredLowStock.map((i, idx) => [
                        idx + 1,
                        i.id,
                        i.name,
                        `${i.quantity} ${i.unit || 'Nos'}`,
                        i.lastUpdated.split('T')[0],
                        'Critical',
                        getItemBranchLocation(i),
                        i.minStock || 0,
                        i.assetStatus || 'Spare'
                    ]);
                    break;
                case 'vendors':
                    rows = vendors.map((v, idx) => [idx + 1, v.id, v.name, 'N/A', 'N/A', 'Active']);
                    break;
                case 'tickets':
                    rows = filteredTickets.map((t, idx) => [idx + 1, t.id, t.description.replace(/\n/g, ' '), '1 Unit', t.dateCreated.split('T')[0], t.status]);
                    break;
                case 'petty-cash':
                    rows = filteredPettyCash.map((r, idx) => [idx + 1, r.id, r.purpose, `₹${r.amount}`, r.date.split('T')[0], r.status]);
                    break;
                case 'attendance':
                    rows = filteredAttendance.map((r, idx) => [idx + 1, r.userName, r.status, '1 Day', r.date, r.status]);
                    break;
                case 'internet':
                    rows = filteredInternet.map((v, idx) => [idx + 1, v.customerID || 'N/A', `${v.name} - ${v.planName}`, `₹${v.amount}`, v.expiryDate, 'Active']);
                    break;
                case 'receiving':
                    rows = (filteredLogistics as ReceivingChallan[]).map((c, idx) => [idx + 1, c.id, vendors.find(v => v.id === c.vendorId)?.name || 'N/A', `${c.items.length} Items`, c.dateReceived.split('T')[0], 'Received']);
                    break;
                case 'outward':
                    rows = (filteredLogistics as Invoice[]).map((i, idx) => [idx + 1, i.id, vendors.find(v => v.id === i.vendorId)?.name || 'N/A', `${i.items.length} Items`, i.dateIssued.split('T')[0], 'Issued']);
                    break;
                case 'purchase-orders':
                    rows = (filteredLogistics as PurchaseOrder[]).map((p, idx) => [idx + 1, p.id, vendors.find(v => v.id === p.vendorId)?.name || 'N/A', `${p.items.length} Items`, p.dateCreated.split('T')[0], p.status]);
                    break;
                default:
                    return;
            }

            const csvString = [headers.join(','), ...rows.map(r => r.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))].join('\n');
            const blob = new Blob(["\ufeff" + csvString], { type: 'text/csv;charset=utf-8;' });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = `Vistaran_Report_${activeTab}${branchFileSuffix}_${new Date().toISOString().split('T')[0]}.csv`;
            link.click();
            return;
        }

        setIsExporting(true);
        try {
            const pdf = new jsPDF('p', 'mm', 'a4');
            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            const margin = 15;
            let currentY = 55;

            const drawHeader = (pageNum: number) => {
                pdf.setFillColor(15, 23, 42); // slate-900
                pdf.rect(0, 0, pageWidth, 45, 'F');
                pdf.setTextColor(255, 255, 255);
                pdf.setFontSize(20);
                pdf.setFont('helvetica', 'bold');
                pdf.text("Vistaran Ledger Management", margin, 20);
                pdf.setFontSize(10);
                pdf.setFont('helvetica', 'normal');
                pdf.text(`${activeTab.toUpperCase().replace('-', ' ')} HUB - COMPLIANCE AUDIT`, margin, 28);
                const branchBanner = isBranchScopedTab && branchFilter !== 'all' && selectedBranchLabel
                    ? ` | BRANCH: ${selectedBranchLabel.toUpperCase()}`
                    : '';
                pdf.text(`REPORT RANGE: ${startDate} TO ${endDate}${branchBanner} | PAGE ${pageNum}`, margin, 34);
                pdf.setFontSize(8);
                pdf.text("OFFICIAL ADMINISTRATIVE DOCUMENT", margin, 40);
            };

            const drawTableHeader = (cols: {label: string, width: number}[]) => {
                pdf.setFillColor(241, 245, 249);
                pdf.rect(margin, currentY, pageWidth - (margin * 2), 10, 'F');
                pdf.setTextColor(30, 41, 59);
                pdf.setFontSize(8);
                pdf.setFont('helvetica', 'bold');
                let currentX = margin + 5;
                cols.forEach(col => {
                    pdf.text(col.label, currentX, currentY + 7);
                    currentX += col.width;
                });
                pdf.setDrawColor(226, 232, 240);
                pdf.line(margin, currentY + 10, pageWidth - margin, currentY + 10);
                currentY += 10;
            };

            const drawCellText = (text: string, x: number, y: number, width: number) => {
                const size = 8;
                pdf.setFontSize(size);
                let finalTxt = String(text);
                while (pdf.getTextWidth(finalTxt) > (width - 4) && finalTxt.length > 3) {
                    finalTxt = finalTxt.slice(0, -1);
                }
                if (finalTxt.length < String(text).length) finalTxt += '..';
                pdf.text(finalTxt, x, y);
            };

            let pageNum = 1;
            drawHeader(pageNum);

            let columns: {label: string, width: number}[] = [];
            let reportRows: (string | number)[][] = [];

            // Define specific column structures
            if (activeTab === 'inventory') {
                pdf.setProperties({ title: 'Vistaran Asset Master Registry' });
                columns = [
                    {label: 'S/N', width: 8}, 
                    {label: 'TAG ID', width: 20}, 
                    {label: 'MODEL / BRAND', width: 35}, 
                    {label: 'BRANCH / LOC', width: 30},
                    {label: 'QTY', width: 12},
                    {label: 'SERIAL / IMEI', width: 25}, 
                    {label: 'SPECS (RAM/HDD/CPU)', width: 28}, 
                    {label: 'STATUS', width: 22}
                ];
            } else {
                columns = [{label: 'S/N', width: 10}, {label: 'REF / ID', width: 30}, {label: 'CORE CONTENT', width: 65}, {label: 'QTY / UNITS', width: 30}, {label: 'DATE', width: 25}, {label: 'STATUS', width: 20}];
            }

            if (activeTab === 'attendance') {
                columns = [{label: 'S/N', width: 10}, {label: 'STAFF', width: 45}, {label: 'DATE', width: 30}, {label: 'IN-PUNCH', width: 50}, {label: 'OUT-PUNCH', width: 50}];
                drawTableHeader(columns);
                
                for (let i = 0; i < filteredAttendance.length; i++) {
                    const r = filteredAttendance[i];
                    if (currentY + 30 > pageHeight - 20) {
                        pdf.addPage();
                        pageNum++;
                        drawHeader(pageNum);
                        currentY = 55;
                        drawTableHeader(columns);
                    }
                    
                    if (i % 2 !== 0) {
                        pdf.setFillColor(252, 252, 252);
                        pdf.rect(margin, currentY, pageWidth - (margin * 2), 25, 'F');
                    }

                    pdf.setTextColor(30, 41, 59);
                    pdf.setFont('helvetica', 'bold');
                    pdf.text(String(i + 1), margin + 5, currentY + 8);
                    pdf.text(r.userName.toUpperCase(), margin + 15, currentY + 8);
                    pdf.setFont('helvetica', 'normal');
                    pdf.text(r.date, margin + margin + 45, currentY + 8);

                    // Add Photos for Attendance
                    if (r.photo) {
                        try {
                            pdf.addImage(r.photo, 'JPEG', margin + 90, currentY + 2, 20, 20);
                            pdf.setFontSize(6);
                            pdf.text(new Date(r.checkIn).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}), margin + 90, currentY + 24);
                        } catch { /* ignore */ }
                    }
                    if (r.checkOutPhoto) {
                        try {
                            pdf.addImage(r.checkOutPhoto, 'JPEG', margin + 140, currentY + 2, 20, 20);
                            pdf.setFontSize(6);
                            pdf.text(new Date(r.checkOut).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}), margin + 140, currentY + 24);
                        } catch { /* ignore */ }
                    } else if (r.checkOut) {
                         pdf.setFontSize(7);
                         pdf.text(new Date(r.checkOut).toLocaleTimeString(), margin + 140, currentY + 12);
                    } else {
                        pdf.setFontSize(7);
                        pdf.text("ON DUTY", margin + 140, currentY + 12);
                    }

                    currentY += 25;
                }
            } else {
                // Default table handling for other report types
                switch(activeTab) {
                    case 'inventory':
                        reportRows = filteredInventory.map((i, idx) => [
                            idx + 1, 
                            i.id, 
                            `${i.brand || ''} ${i.name}`, 
                            getItemBranchLocation(i),
                            `${i.quantity} ${i.unit || 'Nos'}`,
                            `${i.serialNumber || i.imei || 'N/A'}`, 
                            `${i.ram || '-'}/${i.storage || '-'}/${i.processor || '-'}`, 
                            i.assetStatus === AssetStatus.SOLD && i.salePrice !== undefined
                                ? `Sold (Rs.${Number(i.salePrice).toLocaleString('en-IN')})`
                                : (i.assetStatus || 'Spare')
                        ]);
                        break;
                    case 'lowStock':
                        reportRows = filteredLowStock.map((i, idx) => [idx + 1, i.id, `${i.name} (${getItemBranchLocation(i)})`, `${i.quantity} ${i.unit}`, i.lastUpdated.split('T')[0], 'Critical']);
                        break;
                    case 'petty-cash':
                        reportRows = filteredPettyCash.map((r, idx) => [idx + 1, r.id, r.userName, `₹${r.amount}`, r.date.split('T')[0], r.status]);
                        break;
                    case 'tickets':
                        reportRows = filteredTickets.map((t, idx) => [idx + 1, t.id, t.description, '1 Unit', t.dateCreated.split('T')[0], t.status]);
                        break;
                    case 'internet':
                        reportRows = filteredInternet.map((v, idx) => [idx + 1, v.customerID || 'N/A', v.name, `₹${v.amount}`, v.expiryDate, 'Active']);
                        break;
                    case 'receiving':
                    case 'outward':
                        reportRows = (filteredLogistics as (ReceivingChallan | Invoice)[]).map((l, idx) => [idx + 1, l.id, vendors.find(v => v.id === l.vendorId)?.name || 'N/A', `${l.items.length} Items`, ('dateReceived' in l ? l.dateReceived : l.dateIssued).split('T')[0], 'purpose' in l ? (l.purpose || 'N/A') : 'N/A']);
                        break;
                    case 'purchase-orders':
                        reportRows = (filteredLogistics as PurchaseOrder[]).map((p, idx) => [idx + 1, p.id, vendors.find(v => v.id === p.vendorId)?.name || 'N/A', `${p.items.length} Items`, p.dateCreated.split('T')[0], p.status]);
                        break;
                    case 'vendors':
                        reportRows = vendors.map((v, idx) => [idx + 1, v.id, v.name, 'N/A', 'N/A', 'Active']);
                        break;
                }

                drawTableHeader(columns);

                reportRows.forEach((row, i) => {
                    if (currentY + 15 > pageHeight - 20) {
                        pdf.addPage();
                        pageNum++;
                        drawHeader(pageNum);
                        currentY = 55;
                        drawTableHeader(columns);
                    }
                    
                    if (i % 2 !== 0) {
                        pdf.setFillColor(252, 252, 252);
                        pdf.rect(margin, currentY, pageWidth - (margin * 2), 10, 'F');
                    }

                    pdf.setTextColor(30, 41, 59);
                    pdf.setFont('helvetica', 'normal');
                    let currentX = margin + 5;
                    row.forEach((cell, cellIdx) => {
                        drawCellText(String(cell), currentX, currentY + 6.5, columns[cellIdx].width);
                        currentX += columns[cellIdx].width;
                    });
                    currentY += 10;
                });

                if (activeTab === 'inventory' && filteredSoldValue > 0) {
                    if (currentY + 18 > pageHeight - 20) {
                        pdf.addPage();
                        pageNum++;
                        drawHeader(pageNum);
                        currentY = 55;
                    }
                    pdf.setFillColor(245, 243, 255);
                    pdf.rect(margin, currentY + 4, pageWidth - (margin * 2), 11, 'F');
                    pdf.setTextColor(109, 40, 217);
                    pdf.setFontSize(9);
                    pdf.setFont('helvetica', 'bold');
                    pdf.text(`TOTAL SOLD ASSETS REVENUE: Rs. ${filteredSoldValue.toLocaleString('en-IN')}`, margin + 5, currentY + 11.5);
                }
            }

            pdf.save(`Vistaran_Master_Ledger_${activeTab}${branchFileSuffix}_${new Date().toISOString().split('T')[0]}.pdf`);
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <div className="space-y-6 pb-20">
            {/* Top Mode Switcher */}
            <div className="flex flex-wrap items-center gap-2 no-print">
                <button
                    onClick={() => setSectionView('analytics')}
                    className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition ${
                        sectionView === 'analytics'
                            ? 'bg-[#0B1F3A] text-white shadow-md'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                    }`}
                >
                    <i className="fas fa-chart-simple"></i>
                    Analytics Dashboard
                </button>
                <button
                    onClick={() => setSectionView('amc')}
                    className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition ${
                        sectionView === 'amc'
                            ? 'bg-[#0B1F3A] text-white shadow-md'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                    }`}
                >
                    <i className="fas fa-shield-halved"></i>
                    D. AMC & Warranty Reminder
                    {amcAlertCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-rose-500 text-white leading-none">
                            {amcAlertCount}
                        </span>
                    )}
                </button>
                <button
                    onClick={() => setSectionView('maintenance')}
                    className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition ${
                        sectionView === 'maintenance'
                            ? 'bg-[#0B1F3A] text-white shadow-md'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                    }`}
                >
                    <i className="fas fa-screwdriver-wrench"></i>
                    Preventive Maintenance
                    {maintenanceAlertCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-slate-950 leading-none">
                            {maintenanceAlertCount}
                        </span>
                    )}
                </button>
                <button
                    onClick={() => setSectionView('detailed')}
                    className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition ${
                        sectionView === 'detailed'
                            ? 'bg-[#0B1F3A] text-white shadow-md'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                    }`}
                >
                    <i className="fas fa-file-export"></i>
                    Detailed Reports (CSV/PDF)
                </button>
            </div>

            {sectionView === 'analytics' && (
                <AnalyticsOverview
                    tickets={allTickets}
                    technicians={technicians}
                    departments={departments}
                    inventory={inventory}
                    attendance={allAttendance}
                    reimbursements={allPettyCash}
                    internetVendors={allInternet}
                    vendors={vendors}
                    challans={challans}
                    invoices={invoices}
                    purchaseOrders={purchaseOrders}
                    amcReminders={activeAmcReminders}
                    maintenanceTasks={activeMaintenance}
                    onOpenAmcTab={() => setSectionView('amc')}
                    onOpenMaintenanceTab={() => setSectionView('maintenance')}
                    onOpenReportsTab={() => setSectionView('detailed')}
                />
            )}

            {sectionView === 'amc' && (
                <AmcWarrantyPanel
                    reminders={activeAmcReminders}
                    setReminders={handleSetAmcReminders}
                    notifications={notifications}
                    onNotifyAdmin={onNotifyAdmin}
                    branches={amcBranches}
                />
            )}

            {sectionView === 'maintenance' && (
                <PreventiveMaintenancePanel
                    tasks={activeMaintenance}
                    setTasks={handleSetMaintenance}
                    technicians={technicians}
                    branches={amcBranches}
                />
            )}

            {sectionView === 'detailed' && (
                <>
            <header className="flex flex-col md:flex-row justify-between md:items-center gap-4 no-print bg-slate-900 p-8 rounded-[40px] text-white shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-3xl -translate-y-20 translate-x-20"></div>
                <div className="relative z-10">
                    <h2 className="text-4xl font-black uppercase tracking-tighter leading-none">Administrative Intelligence</h2>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-2 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                        Vistaran Health Care Services Pvt. Ltd.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2 relative z-10">
                    <button onClick={() => handleExport('csv')} className="bg-emerald-600 hover:bg-emerald-700 px-6 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-lg transition-all active:scale-95 flex items-center gap-2">
                        <i className="fas fa-file-excel text-sm"></i> CSV Export
                    </button>
                    <button onClick={() => handleExport('pdf')} className="bg-rose-600 hover:bg-rose-700 px-6 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-lg transition-all active:scale-95 flex items-center gap-2">
                        <i className="fas fa-file-pdf text-sm"></i> PDF Report
                    </button>
                </div>
            </header>

            <div className="bg-white dark:bg-slate-800 p-8 rounded-[40px] border border-slate-100 dark:border-slate-700 no-print space-y-8 shadow-sm">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-3">
                        <label className="text-[10px] font-black uppercase text-slate-400 block mb-3 tracking-widest px-1">Analytical Domain</label>
                        <select 
                            value={activeTab} 
                            onChange={e => setActiveTab(e.target.value as ReportTab)}
                            className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-bold text-sm focus:ring-4 focus:ring-primary/10 outline-none transition-all shadow-inner"
                        >
                            <option value="inventory">Asset Master Registry</option>
                            <option value="attendance">Staff Presence Log (Visual)</option>
                            <option value="petty-cash">Petty Cash Ledger</option>
                            <option value="receiving">Inward Material (Receiving)</option>
                            <option value="outward">Outward Material (Issuing)</option>
                            <option value="internet">ISP Subscription Status</option>
                            <option value="tickets">Support Incident History</option>
                            <option value="purchase-orders">Purchase Order Archive</option>
                            <option value="vendors">Entity Directory</option>
                            <option value="lowStock">Low Stock Analytics</option>
                            <option value="automation">DSR Automation (Auto-Email)</option>
                        </select>
                    </div>

                    <div className="lg:col-span-4 space-y-4">
                        <label className="text-[10px] font-black uppercase text-slate-400 block mb-3 tracking-widest px-1">Timeline Parameters</label>
                        <div className="flex flex-wrap gap-2 mb-4">
                            {[
                                { l: 'Today', d: 0 },
                                { l: '7D', d: 7 },
                                { l: '30D', d: 30 },
                                { l: '90D', d: 90 },
                                { l: 'YTD', d: 'ytd' }
                            ].map(btn => (
                                <button 
                                    key={btn.l} 
                                    onClick={() => setQuickRange(btn.d as (number | 'ytd'))}
                                    className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border dark:border-slate-700 ${btn.l === 'Today' && startDate === new Date().toISOString().split('T')[0] ? 'bg-primary text-white shadow-lg' : 'bg-slate-50 dark:bg-slate-900 text-slate-400 hover:text-slate-700'}`}
                                >
                                    {btn.l}
                                </button>
                            ))}
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black text-xs outline-none" />
                            <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black text-xs outline-none" />
                        </div>
                    </div>

                    <div className="lg:col-span-2">
                        <label className="text-[10px] font-black uppercase text-slate-400 block mb-3 tracking-widest px-1">Scope Filter</label>
                        <select 
                            value={deptFilter} 
                            onChange={e => setDeptFilter(e.target.value)}
                            className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-bold text-sm focus:ring-4 focus:ring-primary/10 outline-none transition-all shadow-inner"
                        >
                            <option value="all">Consolidated View</option>
                            {departments.map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                    </div>

                    <div className="lg:col-span-3">
                        <label className="text-[10px] font-black uppercase text-slate-400 block mb-3 tracking-widest px-1">Branch / Location Filter</label>
                        <select 
                            value={branchFilter} 
                            onChange={e => setBranchFilter(e.target.value)}
                            disabled={activeTab !== 'inventory' && activeTab !== 'lowStock'}
                            className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-bold text-sm focus:ring-4 focus:ring-primary/10 outline-none transition-all shadow-inner disabled:opacity-50"
                        >
                            <option value="all">All Branches ({inventory.length})</option>
                            {branchOptions.map(b => (
                                <option key={b.key} value={b.key}>{b.label} ({b.count})</option>
                            ))}
                        </select>
                        {(activeTab === 'inventory' || activeTab === 'lowStock') && branchFilter !== 'all' && (
                            <p className="text-[9px] text-emerald-600 dark:text-emerald-400 font-black uppercase tracking-wider mt-2 px-1">
                                Active: {selectedBranchLabel}
                            </p>
                        )}
                        {activeTab === 'inventory' && (
                            <div className="mt-3">
                                <label className="text-[9px] font-black uppercase text-slate-400 block mb-1.5 tracking-widest px-1">Asset Status Filter</label>
                                <select
                                    value={assetStatusFilter}
                                    onChange={e => setAssetStatusFilter(e.target.value)}
                                    className="w-full p-3 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-bold text-xs focus:ring-4 focus:ring-primary/10 outline-none transition-all shadow-inner"
                                >
                                    <option value="all">All Asset Statuses</option>
                                    {Object.values(AssetStatus).map(s => (
                                        <option key={s} value={s}>{s}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 no-print">
                <MetricCard 
                    title={activeTab === 'automation' ? 'Live Tickets Today' : `Reported ${currentMetrics.label}`} 
                    value={currentMetrics.total} 
                    iconClass={activeTab === 'automation' ? 'fas fa-ticket' : 'fas fa-layer-group'} 
                    colorClass="text-blue-500" 
                />
                <MetricCard 
                    title={activeTab === 'automation' ? 'Staff Punches Today' : currentMetrics.sLabel} 
                    value={currentMetrics.secondary} 
                    iconClass={activeTab === 'automation' ? 'fas fa-user-clock' : 'fas fa-chart-line'} 
                    colorClass="text-emerald-500" 
                />
                <MetricCard 
                    title={activeTab === 'automation' ? 'Critical Assets' : (activeTab === 'inventory' && (currentMetrics as any).additional ? (currentMetrics as any).aLabel : "Compliance Score")} 
                    value={activeTab === 'automation' ? (currentMetrics as any).additional : (activeTab === 'inventory' && (currentMetrics as any).additional ? (currentMetrics as any).additional : "100%")} 
                    iconClass={activeTab === 'automation' ? 'fas fa-box-warning' : (activeTab === 'inventory' && (currentMetrics as any).additional ? 'fas fa-indian-rupee-sign' : 'fas fa-shield-check')} 
                    colorClass={activeTab === 'automation' ? 'text-rose-500' : (activeTab === 'inventory' && (currentMetrics as any).additional ? 'text-purple-600' : 'text-indigo-500')} 
                />
                <MetricCard 
                    title={activeTab === 'automation' ? 'Execution History' : "Time Window"} 
                    value={activeTab === 'automation' ? dsrLogs.length : `${Math.ceil((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000) + 1} Days`} 
                    iconClass={activeTab === 'automation' ? 'fas fa-history' : 'fas fa-calendar-range'} 
                    colorClass="text-amber-500" 
                />
            </div>

            <div className="bg-white dark:bg-slate-800 rounded-[40px] shadow-2xl border border-slate-100 dark:border-slate-700 overflow-hidden no-print">
                <div className="p-8 border-b dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 flex justify-between items-center">
                    <h3 className="text-xl font-black text-slate-800 dark:text-white uppercase tracking-tighter flex items-center gap-2">
                        <i className="fas fa-eye text-primary"></i> Live Stream Preview
                    </h3>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Displaying first 100 period records</p>
                </div>
                <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-700">
                        <thead className="bg-slate-50/50 dark:bg-slate-900/50">
                            <tr>
                                <th className="px-6 py-4 text-left text-[10px] font-black uppercase text-slate-400 w-12">S/N</th>
                                <th className="px-6 py-4 text-left text-[10px] font-black uppercase text-slate-400">Reference / ID</th>
                                <th className="px-6 py-4 text-left text-[10px] font-black uppercase text-slate-400">Core Content</th>
                                <th className="px-6 py-4 text-left text-[10px] font-black uppercase text-slate-400">QTY / Units</th>
                                <th className="px-6 py-4 text-left text-[10px] font-black uppercase text-slate-400">Date Stamp</th>
                                <th className="px-6 py-4 text-right text-[10px] font-black uppercase text-slate-400">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                            {(() => {
                                let source: (Ticket | AttendanceRecord | InventoryItem | Vendor | ReceivingChallan | Invoice | PurchaseOrder | ReimbursementRequest | InternetVendor)[] = [];
                                if (activeTab === 'inventory') source = filteredInventory;
                                else if (activeTab === 'lowStock') source = filteredLowStock;
                                else if (activeTab === 'vendors') source = vendors;
                                else if (activeTab === 'tickets') source = filteredTickets;
                                else if (activeTab === 'attendance') source = filteredAttendance;
                                else if (activeTab === 'petty-cash') source = filteredPettyCash;
                                else if (activeTab === 'internet') source = filteredInternet;
                                else if (activeTab === 'automation') source = dsrLogs;
                                else source = filteredLogistics as (ReceivingChallan | Invoice | PurchaseOrder)[];

                                return source.slice(0, 100).map((r: any, idx: number) => {
                                    const qty = 'quantity' in r ? `${r.quantity} ${r.unit || 'Nos'}` : 
                                                'items' in r ? `${r.items.length} Items` : 
                                                'amount' in r ? `₹${r.amount}` : 'N/A';
                                    
                                    const dateStamp = 'dateCreated' in r ? r.dateCreated.split('T')[0] :
                                                      'date' in r ? r.date :
                                                      'timestamp' in r ? r.timestamp.split('T')[0] :
                                                      'dateReceived' in r ? r.dateReceived.split('T')[0] :
                                                      'dateIssued' in r ? r.dateIssued.split('T')[0] : 'Historical';

                                    const status = 'status' in r ? r.status :
                                                   'assetStatus' in r ? r.assetStatus : 'Logged';
                                    
                                    let displayName = 'N/A';
                                    if ('userName' in r && r.userName === 'DSR Automation') displayName = r.action;
                                    else if ('name' in r) displayName = 'planName' in r ? `${r.name} - ${r.planName}` : r.name;
                                    else if ('description' in r) displayName = r.description;
                                    else if ('purpose' in r) displayName = r.purpose;
                                    else if ('date' in r) displayName = r.date;

                                    const detailInfo = 'details' in r ? r.details : qty;

                                    return (
                                        <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/20 transition-colors group">
                                            <td className="px-6 py-4 whitespace-nowrap font-black text-slate-400 text-xs">{idx + 1}</td>
                                            <td className="px-6 py-4 whitespace-nowrap font-black text-primary text-xs uppercase tracking-tighter">
                                                {r.id || ('userName' in r ? r.userName.slice(0,8) : 'N/A')}
                                            </td>
                                            <td className="px-6 py-4 text-sm font-bold text-slate-700 dark:text-slate-300 truncate max-w-xs uppercase">
                                                <div>{displayName}</div>
                                                {(activeTab === 'inventory' || activeTab === 'lowStock') && (
                                                    <div className="text-[9px] font-black text-slate-400 tracking-wider mt-0.5">
                                                        <i className="fas fa-location-dot mr-1 text-primary/70"></i>
                                                        {getItemBranchLocation(r)}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-6 py-4 text-[10px] font-black text-slate-600 dark:text-slate-400 uppercase">
                                                {detailInfo}
                                            </td>
                                            <td className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                                {dateStamp}
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex flex-col items-end gap-1">
                                                    <span className={`px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest ${
                                                        ['Resolved', 'Paid', 'Present', 'Fulfilled', 'Active', 'In Use'].includes(status)
                                                            ? 'bg-emerald-100 text-emerald-600'
                                                            : status === AssetStatus.SOLD
                                                                ? 'bg-purple-100 text-purple-700'
                                                                : 'bg-slate-100 dark:bg-slate-700 text-slate-500'
                                                    }`}>
                                                        {status}
                                                    </span>
                                                    {status === AssetStatus.SOLD && r.salePrice !== undefined && (
                                                        <span className="text-[10px] font-black text-purple-600 dark:text-purple-300">
                                                            ₹{Number(r.salePrice).toLocaleString('en-IN')}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                });
                            })()}
                        </tbody>
                    </table>
                    {filteredInventory.length === 0 && activeTab === 'inventory' && (
                        <div className="p-20 text-center text-slate-300 font-black uppercase tracking-widest opacity-20">Registry Empty for Selected Filters</div>
                    )}
                </div>

                {activeTab === 'automation' && (
                    <div className="p-12 space-y-10 animate-fade-in">
                        <div className="flex items-center justify-between border-b dark:border-slate-700 pb-6">
                            <div>
                                <h4 className="text-2xl font-black text-slate-800 dark:text-white uppercase tracking-tighter">Daily Status Report Automation</h4>
                                <p className="text-slate-500 text-xs font-bold mt-1">Configure automatic daily data collection and email delivery.</p>
                            </div>
                            <div className="flex items-center gap-4">
                                <label className="relative inline-flex items-center cursor-pointer">
                                    <input 
                                        type="checkbox" 
                                        className="sr-only peer" 
                                        checked={automationSettings.enabled}
                                        onChange={e => setAutomationSettings({...automationSettings, enabled: e.target.checked})}
                                    />
                                    <div className="w-14 h-7 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-primary"></div>
                                    <span className="ml-3 text-[10px] font-black uppercase text-slate-400 tracking-widest">{automationSettings.enabled ? 'ACTIVE' : 'DISABLED'}</span>
                                </label>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
                            <div className="space-y-6">
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-2 tracking-widest">Scheduled Execution Time</label>
                                    <input 
                                        type="time" 
                                        value={automationSettings.time}
                                        onChange={e => setAutomationSettings({...automationSettings, time: e.target.value})}
                                        className="w-full p-4 bg-slate-50 dark:bg-slate-900 border-2 border-slate-100 dark:border-slate-700 rounded-2xl font-black text-xl outline-none focus:border-primary transition-all"
                                    />
                                    <p className="text-[9px] text-slate-400 mt-2 font-bold uppercase italic tracking-wider">Reports involve data from 00:00 to the current time of execution.</p>
                                </div>

                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-2 tracking-widest">Recipient Emails (Comma Separated)</label>
                                    <input 
                                        type="text" 
                                        value={automationSettings.recipients.join(', ')}
                                        onChange={e => setAutomationSettings({...automationSettings, recipients: e.target.value.split(',').map(s => s.trim()).filter(s => s !== '')})}
                                        className="w-full p-4 bg-slate-50 dark:bg-slate-900 border-2 border-slate-100 dark:border-slate-700 rounded-2xl font-bold text-sm outline-none focus:border-primary transition-all"
                                        placeholder="admin@vistaran.in, support@vistaran.in"
                                    />
                                </div>
                            </div>

                            <div className="bg-primary/5 dark:bg-primary/10 p-8 rounded-[30px] border border-primary/10 flex flex-col justify-between">
                                <div className="space-y-4">
                                    <h5 className="font-black text-primary uppercase tracking-widest text-xs flex items-center gap-2">
                                        <i className="fas fa-info-circle"></i> System Intelligence
                                    </h5>
                                    <ul className="space-y-3">
                                        {[
                                            'Collecting all Support Tickets created today',
                                            'Aggregating Staff Attendance logs with punch times',
                                            'Identifying Inventory Assets below safety stock',
                                            'Compiling Excel (.xlsx) & PDF high-resolution reports',
                                            'Instant SMTP dispatch to configured administrative endpoints'
                                        ].map((item, i) => (
                                            <li key={i} className="flex items-start gap-3 text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase">
                                                <i className="fas fa-check-circle text-primary mt-0.5"></i>
                                                {item}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                                <div className="mt-8 flex gap-3">
                                    <button 
                                        onClick={saveAutomationSettings}
                                        disabled={isSavingSettings}
                                        className="flex-1 bg-primary hover:bg-primary-dark text-white p-4 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2"
                                    >
                                        <i className={isSavingSettings ? 'fas fa-spinner animate-spin' : 'fas fa-save'}></i>
                                        {isSavingSettings ? 'SAVING...' : 'SAVE CONFIGURATION'}
                                    </button>
                                    <button 
                                        onClick={triggerManualReport}
                                        className="bg-white dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 p-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-slate-50 transition-all active:scale-95 flex items-center gap-2"
                                    >
                                        <i className="fas fa-paper-plane"></i> RUN NOW
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {isExporting && (
                <div className="fixed inset-0 bg-slate-900/90 flex items-center justify-center z-[300] backdrop-blur-xl">
                    <div className="bg-white p-16 rounded-[60px] text-center space-y-8 shadow-2xl max-w-sm border border-white/10">
                        <div className="w-24 h-24 border-8 border-primary border-t-transparent rounded-full animate-spin mx-auto shadow-2xl shadow-primary/20"></div>
                        <div>
                            <h5 className="font-black text-2xl uppercase tracking-tighter text-slate-800">Generating Report</h5>
                            <p className="font-bold text-slate-400 uppercase tracking-[0.3em] text-[10px] mt-2 animate-pulse">Compiling database assets...</p>
                        </div>
                    </div>
                </div>
            )}
                </>
            )}
        </div>
    );
};

export default Reports;
