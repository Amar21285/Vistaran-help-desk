
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { AttendanceRecord, AttendanceStatus, Role, User, SalaryStructure, MonthlySalarySlip, Permission, LeaveRequest, LeaveStatus, LeaveType, AppNotification } from '../types';
import { useAuth } from '../hooks/useAuth';
import { useSettings } from '../hooks/useSettings';
import { usePayroll } from '../hooks/usePayroll';
import { logUserAction } from '../utils/auditLogger';
import { jsPDF } from 'jspdf';
import SalaryStructureModal from './SalaryStructureModal';
import AttendanceImportModal from './modals/AttendanceImportModal';
import { calculateWorkedHours, evaluateCheckInStatus, formatShiftBadge } from '../utils/shiftUtils';

interface AttendanceManagementProps {
    users?: User[];
    attendance?: AttendanceRecord[];
    setAttendance?: React.Dispatch<React.SetStateAction<AttendanceRecord[]>>;
    leaves?: LeaveRequest[];
    setLeaves?: React.Dispatch<React.SetStateAction<LeaveRequest[]>>;
    departments?: string[];
    onAddDepartment?: (newDept: string) => void;
    onAddStaff?: () => void;
    onNotify?: (notification: AppNotification) => void;
}

const CameraCapture: React.FC<{ onCapture: (dataUrl: string) => void; onCancel: () => void; isOut?: boolean }> = ({ onCapture, onCancel, isOut }) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [isStreamReady, setIsStreamReady] = useState(false);
    const [stream, setStream] = useState<MediaStream | null>(null);

    useEffect(() => {
        const startCamera = async () => {
            try {
                const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
                setStream(s);
                if (videoRef.current) {
                    videoRef.current.srcObject = s;
                    videoRef.current.onloadedmetadata = () => {
                        videoRef.current?.play();
                        setIsStreamReady(true);
                    };
                }
            } catch {
                alert("Camera access denied. Please enable permissions in your browser settings.");
                onCancel();
            }
        };
        startCamera();
        return () => { if (stream) stream.getTracks().forEach(track => track.stop()); };
    }, [onCancel]);

    const capture = () => {
        if (videoRef.current && canvasRef.current) {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                onCapture(canvas.toDataURL('image/jpeg', 0.8));
            }
        }
    };

    return (
        <div className="fixed inset-0 bg-black/95 flex items-center justify-center z-[200] p-4 backdrop-blur-xl">
            <div className="bg-white dark:bg-slate-900 rounded-[48px] w-full max-w-md overflow-hidden flex flex-col shadow-2xl border border-white/10 animate-in zoom-in-95 duration-300">
                <div className="p-8 border-b dark:border-slate-800 text-center">
                    <h3 className="text-xl font-black uppercase tracking-tighter text-slate-800 dark:text-white flex items-center justify-center gap-2">
                        <i className={`fas ${isOut ? 'fa-door-open' : 'fa-face-viewfinder'} ${isOut ? 'text-indigo-500' : 'text-primary'}`}></i>
                        {isOut ? 'Departure Check' : 'Face ID Verification'}
                    </h3>
                </div>
                <div className="relative aspect-square bg-slate-900 overflow-hidden">
                    <video ref={videoRef} className="w-full h-full object-cover mirror" playsInline muted></video>
                    <div className="absolute inset-0 border-[40px] border-black/20 pointer-events-none">
                         <div className={`w-full h-full border-2 rounded-full animate-pulse ${isOut ? 'border-indigo-500/50' : 'border-primary/50'}`}></div>
                    </div>
                </div>
                <div className="p-8 flex flex-col gap-4">
                    <button onClick={capture} disabled={!isStreamReady} className={`w-full text-white font-black py-5 rounded-2xl shadow-xl active:scale-95 transition-all uppercase tracking-[0.2em] text-xs flex items-center justify-center gap-3 ${isOut ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-primary hover:bg-primary-hover'}`}>
                        <i className="fas fa-camera"></i> {isOut ? 'Log Punch Out' : 'Capture Identity'}
                    </button>
                    <button onClick={onCancel} className="w-full py-3 text-slate-400 font-black uppercase text-[10px] tracking-widest hover:text-red-500 transition-colors">Discard</button>
                </div>
            </div>
            <canvas ref={canvasRef} className="hidden"></canvas>
            <style>{`.mirror { transform: rotateY(180deg); }`}</style>
        </div>
    );
};

const AttendanceManagement: React.FC<AttendanceManagementProps> = ({ users = [], attendance = [], setAttendance = () => {}, leaves = [], setLeaves = () => {}, departments = [], onAddDepartment, onAddStaff, onNotify }) => {
    const { user, realUser, can } = useAuth();
    const [activeSubTab, setActiveSubTab] = useState<'live' | 'history' | 'register' | 'leaves'>('live');
    const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
    const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);
    const [nameSortOrder, setNameSortOrder] = useState<'asc' | 'desc' | 'none'>('none');
    
    // Register View States
    const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
    const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
    const [matrixSortOrder, setMatrixSortOrder] = useState<'asc' | 'desc'>('asc');
    const [selectedDepartment, setSelectedDepartment] = useState<string>('ALL');
    const [showNewDeptInput, setShowNewDeptInput] = useState(false);
    const [newDeptName, setNewDeptName] = useState('');
    
    const [isPunching, setIsPunching] = useState(false);
    const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
    const [showCamera, setShowCamera] = useState(false);
    const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
    const [capturedLocation, setCapturedLocation] = useState<{lat: number, lng: number} | null>(null);
    const [capturedLocationName, setCapturedLocationName] = useState<string>('');
    const [locationStatus, setLocationStatus] = useState<'idle' | 'fetching' | 'success' | 'failed'>('idle');
    const [editingRecord, setEditingRecord] = useState<AttendanceRecord | null>(null);
    const [salaryUser, setSalaryUser] = useState<User | null>(null);
    const [isImportModalOpen, setIsImportModalOpen] = useState(false);
    
    // Leaves State
    const [leaveType, setLeaveType] = useState<LeaveType>(LeaveType.CASUAL_LEAVE);
    const [leaveReason, setLeaveReason] = useState('');
    const [leaveStartDate, setLeaveStartDate] = useState(new Date().toISOString().split('T')[0]);
    const [leaveEndDate, setLeaveEndDate] = useState(new Date().toISOString().split('T')[0]);
    
    const { companyDetails } = useSettings();
    const { getSalaryStructure, updateSalaryStructure } = usePayroll();
    
    const isAdmin = realUser?.role === Role.ADMIN || user?.role === Role.ADMIN;
    const todayStr = new Date().toISOString().split('T')[0];

    // Base Staff and Admin members for attendance monitoring (excluding branch users)
    const allStaffMembers = useMemo(() => users.filter(u => u.role === Role.STAFF || u.role === Role.ADMIN), [users]);

    const availableDepartments = useMemo(() => {
        const set = new Set<string>(departments);
        allStaffMembers.forEach(s => {
            if (s.department) set.add(s.department);
        });
        return Array.from(set);
    }, [departments, allStaffMembers]);

    const staffMembers = useMemo(() => {
        if (selectedDepartment === 'ALL') return allStaffMembers;
        return allStaffMembers.filter(
            u => (u.department || '').toLowerCase() === selectedDepartment.toLowerCase()
        );
    }, [allStaffMembers, selectedDepartment]);

    const handleCreateDepartment = () => {
        const trimmed = newDeptName.trim();
        if (!trimmed) return;
        const existing = availableDepartments.find(d => d.toLowerCase() === trimmed.toLowerCase());
        if (existing) {
            setSelectedDepartment(existing);
        } else {
            onAddDepartment?.(trimmed);
            setSelectedDepartment(trimmed);
        }
        setNewDeptName('');
        setShowNewDeptInput(false);
    };

    const todayRecord = useMemo(() => attendance.find(r => r.userId === user?.id && r.date === todayStr), [attendance, user, todayStr]);
    const isOutMode = !!(todayRecord && !todayRecord.checkOut);
    const isDayComplete = !!(todayRecord && todayRecord.checkOut);

    const fetchLocation = () => {
        setLocationStatus('fetching');
        if (!navigator.geolocation) {
            alert("GPRS/GPS is not supported by your browser.");
            setLocationStatus('failed');
            return;
        }
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                setCapturedLocation({ lat, lng });
                
                try {
                    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`);
                    const data = await response.json();
                    if (data && data.display_name) {
                        setCapturedLocationName(data.display_name);
                    } else {
                        throw new Error("No display_name in Nominatim response");
                    }
                } catch (e) {
                    console.error("Nominatim failed, trying BigDataCloud fallback", e);
                    try {
                        const bdcResponse = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`);
                        const bdcData = await bdcResponse.json();
                        if (bdcData && (bdcData.locality || bdcData.city)) {
                            const locName = [bdcData.locality, bdcData.city, bdcData.principalSubdivision].filter(Boolean).join(', ');
                            setCapturedLocationName(locName);
                        }
                    } catch (err) {
                        console.error("All geocoding failed", err);
                    }
                }
                
                setLocationStatus('success');
            },
            (err) => {
                console.error("GPS System Failure:", err);
                setLocationStatus('failed');
            },
            { enableHighAccuracy: true, timeout: 15000 }
        );
    };

    const handleApplyLeave = (e: React.FormEvent) => {
        e.preventDefault();
        if (!user) return;
        const newLeave: LeaveRequest = {
            id: `LV-${Date.now()}`,
            userId: user.id,
            userName: user.name,
            startDate: leaveStartDate,
            endDate: leaveEndDate,
            type: leaveType,
            reason: leaveReason,
            status: LeaveStatus.PENDING,
            appliedOn: new Date().toISOString()
        };
        setLeaves(prev => [newLeave, ...prev]);
        setLeaveReason('');
        
        if (onNotify) {
            onNotify({
                id: `NOTIF-${Date.now()}`,
                title: 'New Leave Request',
                message: `${user.name} applied for ${leaveType} from ${leaveStartDate} to ${leaveEndDate}.`,
                timestamp: new Date().toISOString(),
                isRead: false,
                type: 'alert',
                targetRole: Role.ADMIN
            });
        }
        
        logUserAction(realUser || user, `Leave Application: Applied for ${leaveType} from ${leaveStartDate} to ${leaveEndDate}`);
        alert('Leave application submitted successfully.');
    };

    const handleLeaveAction = (leaveId: string, status: LeaveStatus) => {
        setLeaves(prev => prev.map(l => l.id === leaveId ? { ...l, status, actionBy: user?.name, actionReason: '' } : l));
        logUserAction(realUser || user, `Leave Management: Marked leave ${leaveId} as ${status}`);
    };

    const handleApplyExcelImport = (recordsToUpsert: AttendanceRecord[], mode: 'all' | 'new_only') => {
        setAttendance(prev => {
            const byKey = new Map<string, AttendanceRecord>();
            prev.forEach(r => byKey.set(`${r.userId}::${r.date}`, r));
            recordsToUpsert.forEach(r => {
                const key = `${r.userId}::${r.date}`;
                if (mode === 'new_only' && byKey.has(key)) return;
                byKey.set(key, r);
            });
            return Array.from(byKey.values()).sort((a, b) => b.date.localeCompare(a.date));
        });
        logUserAction(realUser || user, `Excel Attendance Tally Sync: Applied ${recordsToUpsert.length} record(s) (${mode}).`);
        setIsImportModalOpen(false);
        alert(`Successfully synced ${recordsToUpsert.length} attendance record(s) into the Attendance Registry.`);
    };

    const handleSelfPunch = async () => {
        if (!user || !capturedPhoto) return;
        setIsPunching(true);

        if (isOutMode && todayRecord) {
            // Updating existing record with Checkout info + automatic worked/OT hours
            const checkOutIso = new Date().toISOString();
            const workInfo = calculateWorkedHours(todayRecord.checkIn, checkOutIso, user.shiftHours || 9);
            const otNote = workInfo.overtimeHours > 0 ? ` | Worked ${workInfo.label}` : ` | Worked ${workInfo.label}`;
            setAttendance(prev => prev.map(r => 
                r.id === todayRecord.id 
                    ? { 
                        ...r, 
                        checkOut: checkOutIso, 
                        checkOutPhoto: capturedPhoto, 
                        checkOutLocation: capturedLocation ? { lat: capturedLocation.lat, lng: capturedLocation.lng } : undefined,
                        checkOutLocationName: capturedLocationName || undefined,
                        notes: `${r.notes || 'On Time'}${otNote}`,
                        lastUpdated: checkOutIso
                    } 
                    : r
            ));
            logUserAction(realUser || user, `Secure Selfie Check-Out: Logged departure (${workInfo.label}).`);
        } else {
            // Create new In record with automatic Late vs Full Time (Present) evaluation
            const checkInIso = new Date().toISOString();
            const evalResult = evaluateCheckInStatus(user, checkInIso);
            const newRecord: AttendanceRecord = { 
                id: `ATT-${Date.now()}`, 
                userId: user.id, 
                userName: user.name, 
                date: todayStr, 
                checkIn: checkInIso, 
                status: evalResult.status, 
                notes: evalResult.note,
                photo: capturedPhoto,
                location: capturedLocation ? { lat: capturedLocation.lat, lng: capturedLocation.lng } : undefined,
                locationName: capturedLocationName || undefined
            };
            setAttendance(prev => [newRecord, ...prev]);
            logUserAction(realUser || user, `Secure Selfie Check-In: ${evalResult.status} (${evalResult.note}).`);
        }

        setIsPunching(false);
        setCapturedPhoto(null);
        setCapturedLocation(null);
        setCapturedLocationName('');
        setLocationStatus('idle');
    };

    const handleMarkAttendanceAdmin = (staff: User, status: AttendanceStatus) => {
        if (!isAdmin) return;
        setAttendance(prev => {
            const existingIndex = prev.findIndex(r => r.userId === staff.id && r.date === todayStr);
            if (existingIndex !== -1) {
                const updated = [...prev];
                updated[existingIndex] = { ...updated[existingIndex], status, lastUpdated: new Date().toISOString(), notes: 'Admin Override' };
                return updated;
            }
            const newRecord: AttendanceRecord = {
                id: `ATT-${Date.now()}`,
                userId: staff.id,
                userName: staff.name,
                date: todayStr,
                checkIn: new Date().toISOString(),
                status: status,
                notes: 'Manual Admin Entry'
            };
            return [newRecord, ...prev];
        });
        logUserAction(realUser || user, `Administrative Override: Marked ${staff.name} as ${status}.`);
    };

    const handleUpdateRecord = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (!editingRecord || !isAdmin) return;
        
        const formData = new FormData(e.currentTarget);
        const newDate = formData.get('editDate') as string;
        const newInTime = formData.get('editInTime') as string;
        const newOutTime = formData.get('editOutTime') as string;
        let newStatus = formData.get('editStatus') as AttendanceStatus;

        const updatedCheckIn = new Date(`${newDate}T${newInTime}`).toISOString();
        const updatedCheckOut = newOutTime ? new Date(`${newDate}T${newOutTime}`).toISOString() : undefined;

        const targetUser = users.find(u => u.id === editingRecord.userId);
        const evalResult = evaluateCheckInStatus(targetUser, updatedCheckIn);
        // Automatically mark Late or Present (Full Time) based on entered time unless Admin explicitly picked Absent/Leave/Holiday
        if (newStatus === AttendanceStatus.PRESENT || newStatus === AttendanceStatus.LATE) {
            newStatus = evalResult.status;
        }
        const workInfo = calculateWorkedHours(updatedCheckIn, updatedCheckOut, targetUser?.shiftHours || 9);
        const computedNote = updatedCheckOut ? `${evalResult.note} | Worked ${workInfo.label}` : evalResult.note;

        setAttendance(prev => {
            const isNew = !prev.find(r => r.id === editingRecord.id);
            
            if (isNew) {
                const newRecord: AttendanceRecord = {
                    ...editingRecord,
                    id: `ATT-${Date.now()}`,
                    date: newDate,
                    checkIn: updatedCheckIn,
                    checkOut: updatedCheckOut,
                    status: newStatus,
                    lastUpdated: new Date().toISOString(),
                    notes: computedNote
                };
                return [newRecord, ...prev];
            }

            return prev.map(r => 
                r.id === editingRecord.id 
                    ? { 
                        ...r, 
                        date: newDate, 
                        checkIn: updatedCheckIn, 
                        checkOut: updatedCheckOut,
                        status: newStatus, 
                        lastUpdated: new Date().toISOString(), 
                        notes: computedNote
                    } 
                    : r
            );
        });

        logUserAction(realUser || user, `Database Modification: ${!attendance.find(r => r.id === editingRecord.id) ? 'Created' : 'Updated'} record for ${editingRecord.userName} on ${newDate}.`);
        setEditingRecord(null);
    };

    const historyData = useMemo(() => {
        const allowedIds = new Set(staffMembers.map(s => s.id));
        const filtered = attendance.filter(r => {
            if (r.date < startDate || r.date > endDate) return false;
            if (selectedDepartment !== 'ALL' && !allowedIds.has(r.userId)) return false;
            return true;
        });
        
        if (nameSortOrder === 'none') return filtered;
        
        return [...filtered].sort((a, b) => {
            if (nameSortOrder === 'asc') {
                return a.userName.localeCompare(b.userName);
            } else {
                return b.userName.localeCompare(a.userName);
            }
        });
    }, [attendance, startDate, endDate, nameSortOrder, selectedDepartment, staffMembers]);

    const toggleNameSort = () => {
        setNameSortOrder(prev => {
            if (prev === 'none') return 'asc';
            if (prev === 'asc') return 'desc';
            return 'none';
        });
    };

    const handleExportCSV = () => {
        const headers = ["ID", "Staff", "Date", "In Time", "Out Time", "Status", "GPS In", "GPS Out", "Notes"];
        const rows = historyData.map(r => [
            r.id, r.userName, r.date, 
            new Date(r.checkIn).toLocaleTimeString(), 
            r.checkOut ? new Date(r.checkOut).toLocaleTimeString() : 'N/A',
            r.status, 
            r.locationName || (r.location ? `${r.location.lat};${r.location.lng}` : ''), 
            r.checkOutLocationName || (r.checkOutLocation ? `${r.checkOutLocation.lat};${r.checkOutLocation.lng}` : ''),
            r.notes || ''
        ]);
        const csvContent = [headers.join(","), ...rows.map(row => row.join(","))].join("\n");
        const blob = new Blob(["\ufeff" + csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `Attendance_Ledger_${startDate}_to_${endDate}.csv`;
        link.click();
    };

    const handleExportPDF = async () => {
        if (historyData.length === 0) return;
        setIsGeneratingPDF(true);
        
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
                pdf.text("Vistaran Staff Evidence Ledger", margin, 20);
                pdf.setFontSize(10);
                pdf.setFont('helvetica', 'normal');
                pdf.text(`ATTENDANCE AUDIT: ${startDate} TO ${endDate}`, margin, 28);
                pdf.text(`STAMP: ${new Date().toLocaleString()}`, margin, 34);
                pdf.text(`PAGE: ${pageNum}`, pageWidth - 30, 20);
                pdf.setFontSize(8);
                pdf.text("AUTHORIZED FOR PERSONNEL TRACKING & VERIFICATION", margin, 40);
            };

            const drawTableHeaders = (y: number) => {
                pdf.setFillColor(241, 245, 249);
                pdf.rect(margin, y, pageWidth - (margin * 2), 10, 'F');
                pdf.setTextColor(30, 41, 59);
                pdf.setFontSize(7);
                pdf.setFont('helvetica', 'bold');
                pdf.text("STAFF IDENTITY", margin + 5, y + 7);
                pdf.text("DATE & STATUS", margin + 55, y + 7);
                pdf.text("IN-PUNCH SELFIE", margin + 90, y + 7);
                pdf.text("OUT-PUNCH SELFIE", margin + 135, y + 7);
                return y + 10;
            };

            let pageNum = 1;
            drawHeader(pageNum);
            currentY = drawTableHeaders(currentY);

            for (let i = 0; i < historyData.length; i++) {
                const record = historyData[i];
                // Check for page break (Row height increased for photos)
                if (currentY + 30 > pageHeight - 20) {
                    pdf.addPage();
                    pageNum++;
                    drawHeader(pageNum);
                    currentY = drawTableHeaders(55);
                }

                if (i % 2 !== 0) {
                    pdf.setFillColor(252, 252, 252);
                    pdf.rect(margin, currentY, pageWidth - (margin * 2), 25, 'F');
                }

                // Text details
                pdf.setTextColor(30, 41, 59);
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(8);
                pdf.text(record.userName.toUpperCase(), margin + 5, currentY + 8);
                
                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(7);
                pdf.text(`Date: ${record.date}`, margin + 5, currentY + 13);
                pdf.text(`Status: ${record.status}`, margin + 5, currentY + 18);

                pdf.text(`Time: ${new Date(record.checkIn).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}`, margin + 55, currentY + 8);
                pdf.text(`Exit: ${record.checkOut ? new Date(record.checkOut).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : 'ACTIVE'}`, margin + 55, currentY + 13);
                
                const formatLoc = (name?: string, loc?: {lat: number, lng: number}) => {
                    if (name) return name.length > 25 ? name.substring(0, 25) + '...' : name;
                    return loc ? `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}` : 'N/A';
                };

                pdf.setFontSize(6);
                pdf.setTextColor(100, 116, 139);
                pdf.text(`Loc In: ${formatLoc(record.locationName, record.location)}`, margin + 55, currentY + 18);
                pdf.text(`Loc Out: ${formatLoc(record.checkOutLocationName, record.checkOutLocation)}`, margin + 55, currentY + 23);
                pdf.setFontSize(7);
                pdf.setTextColor(30, 41, 59);

                // Punch-In Photo
                if (record.photo) {
                    try {
                        pdf.addImage(record.photo, 'JPEG', margin + 90, currentY + 2, 21, 21);
                        pdf.setDrawColor(0);
                        pdf.setLineWidth(0.1);
                        pdf.rect(margin + 90, currentY + 2, 21, 21);
                    } catch (e) {
                        console.error("PDF In-Photo Error:", e);
                    }
                } else {
                    pdf.setFontSize(6);
                    pdf.setTextColor(150);
                    pdf.text("NO IN-PHOTO", margin + 90, currentY + 12);
                }

                // Punch-Out Photo
                if (record.checkOutPhoto) {
                    try {
                        pdf.addImage(record.checkOutPhoto, 'JPEG', margin + 135, currentY + 2, 21, 21);
                        pdf.setDrawColor(0);
                        pdf.setLineWidth(0.1);
                        pdf.rect(margin + 135, currentY + 2, 21, 21);
                    } catch (e) {
                        console.error("PDF Out-Photo Error:", e);
                    }
                } else {
                    pdf.setFontSize(6);
                    pdf.setTextColor(150);
                    pdf.text(record.checkOut ? "NO OUT-PHOTO" : "SHIFT ACTIVE", margin + 135, currentY + 12);
                }

                currentY += 25;
            }

            pdf.save(`Vistaran_Staff_Visual_Ledger_${startDate}_${endDate}.pdf`);
        } finally {
            setIsGeneratingPDF(false);
        }
    };

    const handleExportSalarySlipPDF = async () => {
        if (!selectedEmployeeId || !registerData.length) return;
        setIsGeneratingPDF(true);
        const employee = staffMembers.find(s => s.id === selectedEmployeeId);
        const structure = getSalaryStructure(selectedEmployeeId);
        
        if (!structure) {
            alert("Please configure Salary Structure for this employee first.");
            setIsGeneratingPDF(false);
            setSalaryUser(employee || null);
            return;
        }

        const monthName = new Date(selectedYear, selectedMonth).toLocaleString('default', { month: 'long' });
        const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
        
        // Calculate Attendance Summary
        const summary = registerData.reduce((acc, day) => {
            if (day.record) {
                if (day.record.status === AttendanceStatus.PRESENT) acc.present++;
                else if (day.record.status === AttendanceStatus.LATE) acc.present++; // Late is treated as present for salary
                else if (day.record.status === AttendanceStatus.ABSENT) acc.absent++;
                else if (day.record.status === AttendanceStatus.HOLIDAY) acc.holiday++;
            } else if (day.isPast) {
                acc.absent++;
            }
            return acc;
        }, { present: 0, absent: 0, holiday: 0 });

        const paidDays = summary.present + summary.holiday;
        const lopDays = summary.absent;
        
        // Calculations
        const totalEarnings = (structure.basic || 0) + (structure.hra || 0) + (structure.conveyance || 0) + (structure.medical || 0) + (structure.specialAllowance || 0);
        const perDaySalary = totalEarnings / daysInMonth;
        const lopAmount = perDaySalary * lopDays;
        const totalDeductions = (structure.pf || 0) + (structure.esi || 0) + (structure.professionalTax || 0) + (structure.tds || 0) + (structure.otherDeductions || 0) + lopAmount;
        const netPayable = totalEarnings - totalDeductions;

        try {
            const pdf = new jsPDF('p', 'mm', 'a4');
            const pageWidth = pdf.internal.pageSize.getWidth();
            const margin = 15;
            let cy = 20;

            // Company Header
            pdf.setFontSize(20);
            pdf.setFont('helvetica', 'bold');
            pdf.setTextColor(15, 23, 42);
            pdf.text(companyDetails.name.toUpperCase(), margin, cy);
            cy += 8;
            
            pdf.setFontSize(8);
            pdf.setFont('helvetica', 'normal');
            pdf.setTextColor(100, 116, 139);
            pdf.text(companyDetails.address, margin, cy, { maxWidth: 100 });
            cy += 12;

            pdf.setDrawColor(226, 232, 240);
            pdf.setLineWidth(0.5);
            pdf.line(margin, cy, pageWidth - margin, cy);
            cy += 10;

            // Payslip Title
            pdf.setFontSize(14);
            pdf.setFont('helvetica', 'bold');
            pdf.setTextColor(15, 23, 42);
            pdf.text(`PAYSLIP FOR THE MONTH OF ${monthName.toUpperCase()} ${selectedYear}`, pageWidth / 2, cy, { align: 'center' });
            cy += 12;

            // Employee Details Grid
            pdf.setFillColor(248, 250, 252);
            pdf.rect(margin, cy, pageWidth - (margin * 2), 40, 'F');
            
            let gridY = cy + 8;
            pdf.setFontSize(8);
            pdf.setTextColor(100, 116, 139);
            pdf.setFont('helvetica', 'bold');
            
            pdf.text("EMPLOYEE NAME", margin + 5, gridY);
            pdf.text("DESIGNATION", margin + 5, gridY + 10);
            pdf.text("DEPARTMENT", margin + 5, gridY + 20);
            
            pdf.text("EMPLOYEE ID", margin + 100, gridY);
            pdf.text("BANK NAME", margin + 100, gridY + 10);
            pdf.text("ACCOUNT NO", margin + 100, gridY + 20);

            pdf.setTextColor(30, 41, 59);
            pdf.setFont('helvetica', 'normal');
            pdf.text(employee?.name || 'N/A', margin + 45, gridY);
            pdf.text(employee?.designation || 'N/A', margin + 45, gridY + 10);
            pdf.text(employee?.department || 'N/A', margin + 45, gridY + 20);
            
            pdf.text(employee?.employeeId || 'N/A', margin + 140, gridY);
            pdf.text(structure.bankName || 'N/A', margin + 140, gridY + 10);
            pdf.text(structure.accountNumber || 'N/A', margin + 140, gridY + 20);
            
            cy += 45;

            // Attendance Summary
            pdf.setFillColor(241, 245, 249);
            pdf.rect(margin, cy, pageWidth - (margin * 2), 10, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.text("ATTENDANCE SUMMARY", margin + 5, cy + 6.5);
            
            cy += 15;
            pdf.setFont('helvetica', 'normal');
            pdf.text(`Total Days: ${daysInMonth}`, margin + 5, cy);
            pdf.text(`Paid Days: ${paidDays}`, margin + 50, cy);
            pdf.text(`LOP Days: ${lopDays}`, margin + 100, cy);
            
            cy += 15;

            // Earnings & Deductions Table
            const tableW = (pageWidth - (margin * 2)) / 2;
            const tableH = 70;
            
            // Earnings Header
            pdf.setFillColor(15, 23, 42);
            pdf.rect(margin, cy, tableW, 8, 'F');
            pdf.setTextColor(255, 255, 255);
            pdf.text("EARNINGS", margin + 5, cy + 5.5);
            pdf.text("AMOUNT", margin + tableW - 15, cy + 5.5, { align: 'right' });
            
            // Deductions Header
            pdf.setFillColor(71, 85, 105);
            pdf.rect(margin + tableW, cy, tableW, 8, 'F');
            pdf.setTextColor(255, 255, 255);
            pdf.text("DEDUCTIONS", margin + tableW + 5, cy + 5.5);
            pdf.text("AMOUNT", margin + (tableW * 2) - 15, cy + 5.5, { align: 'right' });
            
            cy += 8;
            pdf.setTextColor(30, 41, 59);
            pdf.setDrawColor(226, 232, 240);
            pdf.rect(margin, cy, tableW, tableH);
            pdf.rect(margin + tableW, cy, tableW, tableH);
            
            const renderRow = (label: string, value: number, xOff: number, yOff: number) => {
                pdf.text(label, margin + xOff + 5, cy + yOff);
                pdf.text(value.toFixed(2), margin + xOff + tableW - 15, cy + yOff, { align: 'right' });
            };

            // Earnings Rows
            renderRow("Basic Salary", structure.basic || 0, 0, 8);
            renderRow("HRA", structure.hra || 0, 0, 16);
            renderRow("Conveyance", structure.conveyance || 0, 0, 24);
            renderRow("Medical", structure.medical || 0, 0, 32);
            renderRow("Special Allowance", structure.specialAllowance || 0, 0, 40);
            
            // Deductions Rows
            renderRow("Provident Fund", structure.pf || 0, tableW, 8);
            renderRow("ESI", structure.esi || 0, tableW, 16);
            renderRow("Professional Tax", structure.professionalTax || 0, tableW, 24);
            renderRow("Income Tax (TDS)", structure.tds || 0, tableW, 32);
            renderRow("LOP Deduction", lopAmount, tableW, 40);
            renderRow("Other", structure.otherDeductions || 0, tableW, 48);

            cy += tableH;

            // Totals
            pdf.setFillColor(248, 250, 252);
            pdf.rect(margin, cy, tableW, 10, 'F');
            pdf.rect(margin + tableW, cy, tableW, 10, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.text("TOTAL EARNINGS", margin + 5, cy + 6.5);
            pdf.text(totalEarnings.toFixed(2), margin + tableW - 15, cy + 6.5, { align: 'right' });
            
            pdf.text("TOTAL DEDUCTIONS", margin + tableW + 5, cy + 6.5);
            pdf.text(totalDeductions.toFixed(2), margin + (tableW * 2) - 15, cy + 6.5, { align: 'right' });
            
            cy += 20;

            // Net Payable
            pdf.setFillColor(15, 23, 42);
            pdf.rect(margin, cy, pageWidth - (margin * 2), 15, 'F');
            pdf.setTextColor(255, 255, 255);
            pdf.setFontSize(12);
            pdf.text("NET PAYABLE AMOUNT", margin + 5, cy + 9.5);
            pdf.text(`INR ${netPayable.toFixed(2)}`, pageWidth - margin - 5, cy + 9.5, { align: 'right' });
            
            cy += 25;
            pdf.setTextColor(100, 116, 139);
            pdf.setFontSize(8);
            pdf.setFont('helvetica', 'italic');
            pdf.text("* This is a computer-generated salary slip and does not require a signature.", margin, cy);

            pdf.save(`Salary_Slip_${employee?.name}_${monthName}_${selectedYear}.pdf`);
            logUserAction(realUser || user, `Payroll: Generated salary slip for ${employee?.name} for ${monthName} ${selectedYear}.`);

        } catch (e) {
            console.error("PDF Execution Error:", e);
            alert("Failed to generate PDF. Check console for details.");
        } finally {
            setIsGeneratingPDF(false);
        }
    };

    const handleExportMonthlyRegisterPDF = async () => {
        if (!selectedEmployeeId || !registerData.length) return;
        setIsGeneratingPDF(true);
        const employee = staffMembers.find(s => s.id === selectedEmployeeId);
        const monthName = new Date(selectedYear, selectedMonth).toLocaleString('default', { month: 'long' });

        try {
            const pdf = new jsPDF('p', 'mm', 'a4');
            const pageWidth = pdf.internal.pageSize.getWidth();
            const margin = 15;
            
            // Header
            pdf.setFillColor(15, 23, 42);
            pdf.rect(0, 0, pageWidth, 40, 'F');
            pdf.setTextColor(255, 255, 255);
            pdf.setFontSize(18);
            pdf.setFont('helvetica', 'bold');
            pdf.text("MONTHLY ATTENDANCE REGISTER", margin, 15);
            pdf.setFontSize(10);
            pdf.setFont('helvetica', 'normal');
            pdf.text(`EMPLOYEE: ${employee?.name?.toUpperCase()}`, margin, 23);
            pdf.text(`PERIOD: ${monthName} ${selectedYear}`, margin, 29);
            pdf.text(`GENERATED: ${new Date().toLocaleString()}`, margin, 35);

            // Summary Box
            const summary = registerData.reduce((acc, day) => {
                if (day.record) {
                    if (day.record.status === AttendanceStatus.PRESENT) acc.present++;
                    else if (day.record.status === AttendanceStatus.LATE) acc.late++;
                    else if (day.record.status === AttendanceStatus.ABSENT) acc.absent++;
                    else if (day.record.status === AttendanceStatus.HOLIDAY) acc.holiday++;
                } else if (day.isPast) {
                    acc.absent++;
                }
                return acc;
            }, { present: 0, late: 0, absent: 0, holiday: 0 });

            pdf.setFillColor(241, 245, 249);
            pdf.rect(margin, 45, pageWidth - (margin * 2), 15, 'F');
            pdf.setTextColor(30, 41, 59);
            pdf.setFont('helvetica', 'bold');
            pdf.text(`PRESENT: ${summary.present}`, margin + 5, 54);
            pdf.text(`LATE: ${summary.late}`, margin + 45, 54);
            pdf.text(`ABSENT: ${summary.absent}`, margin + 85, 54);
            pdf.text(`HOLIDAY: ${summary.holiday}`, margin + 125, 54);

            // Table Headers
            let currentY = 70;
            pdf.setFillColor(226, 232, 240);
            pdf.rect(margin, currentY, pageWidth - (margin * 2), 8, 'F');
            pdf.setFontSize(8);
            pdf.text("DATE", margin + 5, currentY + 5);
            pdf.text("DAY", margin + 30, currentY + 5);
            pdf.text("STATUS", margin + 60, currentY + 5);
            pdf.text("IN-TIME", margin + 90, currentY + 5);
            pdf.text("OUT-TIME", margin + 120, currentY + 5);
            pdf.text("NOTES", margin + 150, currentY + 5);
            currentY += 8;

            // Table Rows
            pdf.setFont('helvetica', 'normal');
            registerData.forEach((day, idx) => {
                if (idx % 2 === 0) {
                    pdf.setFillColor(248, 250, 252);
                    pdf.rect(margin, currentY, pageWidth - (margin * 2), 12, 'F');
                }
                
                const dateStr = day.date.split('-')[2];
                const dayName = new Date(day.date).toLocaleDateString('en-US', { weekday: 'short' });
                
                pdf.text(dateStr, margin + 5, currentY + 4);
                pdf.text(dayName, margin + 30, currentY + 4);
                
                if (day.record) {
                    pdf.text(day.record.status, margin + 60, currentY + 4);
                    pdf.text(new Date(day.record.checkIn).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}), margin + 90, currentY + 4);
                    pdf.text(day.record.checkOut ? new Date(day.record.checkOut).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : '--:--', margin + 120, currentY + 4);
                    pdf.text(day.record.notes || '', margin + 150, currentY + 4);
                    
                    const formatLoc = (name?: string, loc?: {lat: number, lng: number}) => {
                        if (name) return name.length > 18 ? name.substring(0, 18) + '...' : name;
                        return loc ? `${loc.lat.toFixed(4)},${loc.lng.toFixed(4)}` : 'N/A';
                    };
                    
                    pdf.setFontSize(6);
                    pdf.setTextColor(100, 116, 139);
                    pdf.text(`Loc In: ${formatLoc(day.record.locationName, day.record.location)}`, margin + 90, currentY + 8);
                    pdf.text(`Loc Out: ${formatLoc(day.record.checkOutLocationName, day.record.checkOutLocation)}`, margin + 120, currentY + 8);
                    pdf.setFontSize(8);
                    pdf.setTextColor(30, 41, 59);
                } else if (day.isPast) {
                    pdf.setTextColor(225, 29, 72);
                    pdf.text("ABSENT", margin + 60, currentY + 4);
                    pdf.setTextColor(30, 41, 59);
                } else {
                    pdf.setTextColor(148, 163, 184);
                    pdf.text("PENDING", margin + 60, currentY + 4);
                    pdf.setTextColor(30, 41, 59);
                }
                
                currentY += 12;
                if (currentY > 280) {
                    pdf.addPage();
                    currentY = 20;
                }
            });

            pdf.save(`Monthly_Register_${employee?.name}_${monthName}_${selectedYear}.pdf`);
        } finally {
            setIsGeneratingPDF(false);
        }
    };

    const handleExportMonthlyRegisterCSV = () => {
        if (!selectedEmployeeId || !registerData.length) return;
        const employee = staffMembers.find(s => s.id === selectedEmployeeId);
        const monthName = new Date(selectedYear, selectedMonth).toLocaleString('default', { month: 'long' });
        
        const headers = ["Date", "Day", "Status", "Punch In", "Punch Out", "GPS In", "GPS Out", "Notes"];
        const rows = registerData.map(day => {
            const dateStr = day.date.split('-')[2];
            const dayName = new Date(day.date).toLocaleDateString('en-US', { weekday: 'short' });
            const inTime = day.record ? new Date(day.record.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "--:--";
            const outTime = day.record?.checkOut ? new Date(day.record.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "--:--";
            const notes = day.record?.notes || "";
            const status = day.record ? day.record.status : (day.isPast ? "ABSENT" : "PENDING");
            const gpsIn = day.record?.locationName || (day.record?.location ? `${day.record.location.lat};${day.record.location.lng}` : "");
            const gpsOut = day.record?.checkOutLocationName || (day.record?.checkOutLocation ? `${day.record.checkOutLocation.lat};${day.record.checkOutLocation.lng}` : "");

            return [
                `${dateStr}-${monthName}-${selectedYear}`,
                dayName,
                status,
                inTime,
                outTime,
                gpsIn,
                gpsOut,
                notes
            ];
        });

        const csvContent = [headers.join(","), ...rows.map(row => row.map(cell => `"${cell}"`).join(","))].join("\n");
        const blob = new Blob(["\ufeff" + csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `Monthly_Register_${employee?.name}_${monthName}_${selectedYear}.csv`;
        link.click();
    };

    const registerData = useMemo(() => {
        if (!selectedEmployeeId) return [];
        const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
        const data = [];
        const now = new Date();
        
        for (let d = 1; d <= daysInMonth; d++) {
            const date = new Date(selectedYear, selectedMonth, d);
            // Fix: Use direct string construction to avoid timezone shifts from toISOString()
            const dateStr = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            let record = attendance.find(r => r.userId === selectedEmployeeId && r.date === dateStr);
            const isPast = date < new Date(now.getFullYear(), now.getMonth(), now.getDate());
            
            if (!record) {
                const leaveForDay = leaves.find(l => 
                    l.userId === selectedEmployeeId && 
                    l.status !== LeaveStatus.REJECTED && 
                    dateStr >= l.startDate && 
                    dateStr <= l.endDate
                );
                if (leaveForDay) {
                     record = {
                         id: `dummy-leave-${selectedEmployeeId}-${dateStr}`,
                         userId: selectedEmployeeId,
                         userName: "", 
                         date: dateStr,
                         checkIn: "",
                         status: AttendanceStatus.ON_LEAVE,
                         notes: `${leaveForDay.status === LeaveStatus.PENDING ? '(Pending) ' : ''}${leaveForDay.type}: ${leaveForDay.reason}`
                     };
                }
            }

            data.push({
                date: dateStr,
                record,
                isPast
            });
        }
        return data;
    }, [attendance, leaves, selectedEmployeeId, selectedMonth, selectedYear]);

    const matrixData = useMemo(() => {
        if (selectedEmployeeId !== '') return [];
        
        const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
        const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
        const now = new Date();
        
        const sortedStaff = [...staffMembers].sort((a, b) => {
            const nameA = a.name.toLowerCase();
            const nameB = b.name.toLowerCase();
            if (matrixSortOrder === 'asc') return nameA.localeCompare(nameB);
            return nameB.localeCompare(nameA);
        });
        
        return sortedStaff.map(staff => {
            const row = days.map(d => {
                const dateStr = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                let record = attendance.find(r => r.userId === staff.id && r.date === dateStr);
                const isPast = new Date(selectedYear, selectedMonth, d) < new Date(now.getFullYear(), now.getMonth(), now.getDate());
                
                if (!record) {
                    const leaveForDay = leaves.find(l => 
                        l.userId === staff.id && 
                        l.status !== LeaveStatus.REJECTED && 
                        dateStr >= l.startDate && 
                        dateStr <= l.endDate
                    );
                    if (leaveForDay) {
                         record = {
                             id: `dummy-leave-${staff.id}-${dateStr}`,
                             userId: staff.id,
                             userName: staff.name,
                             date: dateStr,
                             checkIn: "",
                             status: AttendanceStatus.ON_LEAVE,
                             notes: leaveForDay.type
                         };
                    }
                }

                return {
                    date: d,
                    status: record ? record.status : (isPast ? 'ABSENT' : 'PENDING'),
                    record
                };
            });
            
            const summary = row.reduce((acc, day) => {
                if (day.record) {
                    if (day.record.status === AttendanceStatus.PRESENT) acc.present++;
                    else if (day.record.status === AttendanceStatus.LATE) acc.late++;
                    else if (day.record.status === AttendanceStatus.ABSENT) acc.absent++;
                    else if (day.record.status === AttendanceStatus.HOLIDAY) acc.holiday++;
                    else if (day.record.status === AttendanceStatus.ON_LEAVE) acc.leave = (acc.leave || 0) + 1;
                } else if (day.status === 'ABSENT') {
                    acc.absent++;
                }
                return acc;
            }, { present: 0, late: 0, absent: 0, holiday: 0, leave: 0 });

            return {
                staff,
                row,
                summary
            };
        });
    }, [attendance, leaves, staffMembers, selectedMonth, selectedYear, selectedEmployeeId, matrixSortOrder]);

    const handleExportMatrixPDF = async () => {
        if (!matrixData.length) return;
        setIsGeneratingPDF(true);
        const monthName = new Date(selectedYear, selectedMonth).toLocaleString('default', { month: 'long' });
        
        try {
            const pdf = new jsPDF('l', 'mm', 'a4'); // LANDSCAPE for Matrix
            const pageWidth = pdf.internal.pageSize.getWidth();
            const margin = 10;
            
            // Header
            pdf.setFillColor(15, 23, 42);
            pdf.rect(0, 0, pageWidth, 25, 'F');
            pdf.setTextColor(255, 255, 255);
            pdf.setFontSize(16);
            pdf.setFont('helvetica', 'bold');
            pdf.text("MONTHLY ATTENDANCE MATRIX", margin, 12);
            pdf.setFontSize(10);
            pdf.setFont('helvetica', 'normal');
            pdf.text(`PERIOD: ${monthName} ${selectedYear}  |  GENERATED: ${new Date().toLocaleString()}`, margin, 18);

            let currentY = 35;
            const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
            const colWidth = (pageWidth - margin - 10 - 45 - 25) / daysInMonth; 

            // Table Headers
            pdf.setFillColor(226, 232, 240);
            pdf.rect(margin, currentY, pageWidth - (margin * 2), 7, 'F');
            pdf.setTextColor(0, 0, 0); // Pure black for better print
            pdf.setFontSize(9); // Larger font
            pdf.setFont('helvetica', 'bold');
            
            let currentX = margin + 2;
            pdf.text("S/N", currentX, currentY + 5);
            currentX += 10;
            pdf.text("PERSONNEL", currentX, currentY + 5);
            currentX += 45;
            
            for (let i = 1; i <= daysInMonth; i++) {
                pdf.text(String(i), currentX, currentY + 5);
                currentX += colWidth;
            }
            pdf.text("P", currentX + 2, currentY + 5);
            pdf.text("L", currentX + 10, currentY + 5);
            pdf.text("A", currentX + 18, currentY + 5);
            
            currentY += 7;

            // Rows
            matrixData.forEach((row, idx) => {
                if (idx % 2 === 0) {
                    pdf.setFillColor(248, 250, 252);
                    pdf.rect(margin, currentY, pageWidth - (margin * 2), 6, 'F');
                }
                
                let cx = margin + 2;
                
                // Darker, bolder font for personnel names
                pdf.setTextColor(0, 0, 0);
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(9);
                pdf.text(String(idx + 1), cx, currentY + 4);
                cx += 10;

                let name = row.staff.name.toUpperCase();
                if (name.length > 20) name = name.substring(0, 18) + '..';
                pdf.text(name, cx, currentY + 4);
                cx += 45;
                
                row.row.forEach(day => {
                    const statusStr = day.status === AttendanceStatus.PRESENT ? 'P' :
                                      day.status === AttendanceStatus.LATE ? 'L' :
                                      day.status === AttendanceStatus.HOLIDAY ? 'H' :
                                      day.status === 'PENDING' ? '-' : 'A';
                                      
                    // Darker print-optimized colors
                    if (statusStr === 'P') pdf.setTextColor(0, 128, 0); // Dark Green
                    else if (statusStr === 'L') pdf.setTextColor(200, 100, 0); // Dark Orange
                    else if (statusStr === 'A') pdf.setTextColor(200, 0, 0); // Dark Red
                    else if (statusStr === 'H') pdf.setTextColor(0, 0, 200); // Dark Blue
                    else pdf.setTextColor(100, 100, 100); // Dark Gray
                    
                    pdf.text(statusStr, cx, currentY + 4);
                    cx += colWidth;
                });
                
                pdf.setTextColor(0, 128, 0);
                pdf.text(String(row.summary.present), cx + 2, currentY + 4);
                pdf.setTextColor(200, 100, 0);
                pdf.text(String(row.summary.late), cx + 10, currentY + 4);
                pdf.setTextColor(200, 0, 0);
                pdf.text(String(row.summary.absent), cx + 18, currentY + 4);
                
                pdf.setTextColor(0, 0, 0); // reset
                currentY += 6;
                
                if (currentY > 190) {
                    pdf.addPage();
                    currentY = 20;
                    
                    pdf.setFillColor(226, 232, 240);
                    pdf.rect(margin, currentY, pageWidth - (margin * 2), 7, 'F');
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(9);
                    let currX = margin + 2;
                    pdf.text("S/N", currX, currentY + 5);
                    currX += 10;
                    pdf.text("PERSONNEL", currX, currentY + 5);
                    currX += 45;
                    for (let i = 1; i <= daysInMonth; i++) {
                        pdf.text(String(i), currX, currentY + 5);
                        currX += colWidth;
                    }
                    pdf.text("P", currX + 2, currentY + 5);
                    pdf.text("L", currX + 10, currentY + 5);
                    pdf.text("A", currX + 18, currentY + 5);
                    currentY += 7;
                }
            });

            pdf.save(`Monthly_Attendance_Matrix_${monthName}_${selectedYear}.pdf`);
        } finally {
            setIsGeneratingPDF(false);
        }
    };

    const handleExportMatrixCSV = () => {
        if (!matrixData.length) return;
        const monthName = new Date(selectedYear, selectedMonth).toLocaleString('default', { month: 'long' });
        const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
        
        const headers = ["S/N", "Personnel"];
        for (let i = 1; i <= daysInMonth; i++) {
            headers.push(String(i));
        }
        headers.push("Present", "Late", "Absent");
        
        const rows = matrixData.map((row, idx) => {
            const rowData = [String(idx + 1), row.staff.name];
            row.row.forEach(day => {
                const statusStr = day.status === AttendanceStatus.PRESENT ? 'P' :
                                  day.status === AttendanceStatus.LATE ? 'L' :
                                  day.status === AttendanceStatus.HOLIDAY ? 'H' :
                                  day.status === 'PENDING' ? '-' : 'A';
                rowData.push(statusStr);
            });
            rowData.push(String(row.summary.present), String(row.summary.late), String(row.summary.absent));
            return rowData;
        });

        const csvContent = [headers.join(","), ...rows.map(row => row.map(cell => `"${cell}"`).join(","))].join("\n");
        const blob = new Blob(["\ufeff" + csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `Monthly_Attendance_Matrix_${monthName}_${selectedYear}.csv`;
        link.click();
    };

    return (
        <div className="space-y-10 max-w-6xl mx-auto pb-24">
            {showCamera && <CameraCapture isOut={isOutMode} onCapture={photo => { setCapturedPhoto(photo); setShowCamera(false); fetchLocation(); }} onCancel={() => setShowCamera(false)} />}
            
            <div className="flex justify-between items-end mb-6 bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700">
                <div>
                    <h2 className="text-2xl font-black text-slate-800 dark:text-white flex items-center gap-3">
                        <i className="fas fa-calendar-check text-primary"></i> Attendance Registry
                    </h2>
                    <p className="text-slate-500 dark:text-slate-400 mt-1">Manage staff presence, leaves, and salary structures.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {isAdmin && (
                        <button
                            onClick={() => setIsImportModalOpen(true)}
                            className="px-4 py-2 bg-emerald-600 text-white hover:bg-emerald-700 rounded-xl font-bold transition flex items-center gap-2 shadow-lg shadow-emerald-600/20 text-xs uppercase tracking-wider"
                        >
                            <i className="fas fa-file-excel"></i> Import / Tally Excel
                        </button>
                    )}
                    {onAddStaff && can(Permission.MANAGE_USERS) && (
                        <button onClick={onAddStaff} className="px-4 py-2 bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:hover:bg-emerald-800/50 rounded-xl font-bold transition flex items-center gap-2">
                            <i className="fas fa-user-plus"></i> Add New Staff
                        </button>
                    )}
                </div>
            </div>
            
            <header className="flex flex-col md:flex-row justify-between md:items-end gap-6 no-print">
                <div>
                    <h2 className="text-4xl font-black text-slate-800 dark:text-slate-100 uppercase tracking-tighter leading-none">Staff Registry</h2>
                    <p className="text-slate-500 dark:text-slate-400 font-bold uppercase tracking-widest text-xs mt-2 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-primary animate-ping"></span>
                        Unified Evidence-Based Attendance
                    </p>
                </div>
                
                <nav className="flex p-1 bg-white dark:bg-slate-800 rounded-3xl shadow-xl border border-slate-100 dark:border-slate-700">
                    <button onClick={() => setActiveSubTab('live')} className={`px-6 py-3.5 rounded-2xl font-black uppercase text-[10px] tracking-widest transition-all ${activeSubTab === 'live' ? 'bg-primary text-white shadow-lg' : 'text-slate-400 hover:text-slate-600'}`}>{isAdmin ? 'Punch Monitor' : 'My Punch'}</button>
                    {isAdmin && <button onClick={() => setActiveSubTab('history')} className={`px-6 py-3.5 rounded-2xl font-black uppercase text-[10px] tracking-widest transition-all ${activeSubTab === 'history' ? 'bg-primary text-white shadow-lg' : 'text-slate-400 hover:text-slate-600'}`}>Ledger History</button>}
                    {isAdmin && <button onClick={() => setActiveSubTab('register')} className={`px-6 py-3.5 rounded-2xl font-black uppercase text-[10px] tracking-widest transition-all ${activeSubTab === 'register' ? 'bg-primary text-white shadow-lg' : 'text-slate-400 hover:text-slate-600'}`}>Register</button>}
                    <button onClick={() => setActiveSubTab('leaves')} className={`px-6 py-3.5 rounded-2xl font-black uppercase text-[10px] tracking-widest transition-all ${activeSubTab === 'leaves' ? 'bg-primary text-white shadow-lg' : 'text-slate-400 hover:text-slate-600'}`}>Leaves</button>
                </nav>
            </header>

            {isAdmin && (
                <div className="bg-white dark:bg-slate-800 rounded-3xl p-4 shadow-md border border-slate-100 dark:border-slate-700 no-print space-y-3">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 flex-wrap">
                            <span className="text-[11px] font-black uppercase tracking-widest text-slate-500 flex items-center gap-2">
                                <i className="fas fa-building-user text-primary"></i>
                                Distributor / Department:
                            </span>
                            <select
                                value={selectedDepartment}
                                onChange={(e) => setSelectedDepartment(e.target.value)}
                                className="p-2.5 pr-8 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-primary"
                            >
                                <option value="ALL">All Distributors & Departments ({allStaffMembers.length})</option>
                                {availableDepartments.map(dept => {
                                    const count = allStaffMembers.filter(s => (s.department || '').toLowerCase() === dept.toLowerCase()).length;
                                    return (
                                        <option key={dept} value={dept}>
                                            {dept} ({count})
                                        </option>
                                    );
                                })}
                            </select>
                            <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                                Showing {staffMembers.length} Staff
                            </span>
                        </div>
                        {onAddDepartment && (
                            <div className="flex items-center gap-2">
                                {showNewDeptInput ? (
                                    <>
                                        <input
                                            type="text"
                                            value={newDeptName}
                                            onChange={(e) => setNewDeptName(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    handleCreateDepartment();
                                                }
                                            }}
                                            placeholder="New Distributor / Dept name"
                                            className="px-3 py-2 text-xs font-semibold rounded-xl border border-blue-300 dark:bg-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleCreateDepartment}
                                            className="px-3.5 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-700 text-white"
                                        >
                                            Add
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowNewDeptInput(false)}
                                            className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                                        >
                                            Cancel
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setShowNewDeptInput(true)}
                                        className="px-4 py-2 text-xs font-bold rounded-xl bg-primary/10 hover:bg-primary/20 text-primary flex items-center gap-1.5 transition"
                                    >
                                        <i className="fas fa-plus"></i>
                                        Add New Department
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {activeSubTab === 'live' ? (
                <div className="space-y-10 animate-in fade-in duration-500">
                    {isAdmin ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                                {staffMembers.map(staff => {
                                const record = attendance.find(r => r.userId === staff.id && r.date === todayStr);
                                const todayLeave = leaves.find(l => l.userId === staff.id && l.status !== LeaveStatus.REJECTED && todayStr >= l.startDate && todayStr <= l.endDate);
                                
                                return (
                                    <div key={staff.id} className={`bg-white dark:bg-slate-800 p-6 rounded-[35px] shadow-xl border-2 transition-all group ${record ? 'border-emerald-500/20' : todayLeave ? 'border-cyan-500/20' : 'border-slate-50 dark:border-slate-800'}`}>
                                        <div className="flex items-center gap-4 mb-6">
                                            <div className="relative">
                                                <img src={staff.photo || `https://ui-avatars.com/api/?name=${encodeURIComponent(staff.name)}&background=random`} className="w-14 h-14 rounded-2xl object-cover border-2 dark:border-slate-600 shadow-lg" alt="" />
                                                {record?.checkOut && <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-indigo-500 rounded-full border-2 border-white dark:border-slate-800 flex items-center justify-center text-[10px] text-white shadow-lg"><i className="fas fa-home"></i></div>}
                                                {record && !record.checkOut && <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-emerald-500 rounded-full border-2 border-white dark:border-slate-800 flex items-center justify-center text-[10px] text-white shadow-lg"><i className="fas fa-check"></i></div>}
                                                {!record && todayLeave && <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-cyan-500 rounded-full border-2 border-white dark:border-slate-800 flex items-center justify-center text-[10px] text-white shadow-lg"><i className="fas fa-plane-departure"></i></div>}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <h4 className="font-black text-slate-800 dark:text-white uppercase tracking-tighter truncate leading-tight">{staff.name}</h4>
                                                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mt-1.5">{staff.department}</p>
                                                <p className="text-[9px] font-bold text-blue-600 dark:text-blue-400 mt-1 flex items-center gap-1">
                                                    <i className="fas fa-clock text-[8px]"></i>
                                                    {formatShiftBadge(staff)}
                                                </p>
                                            </div>
                                        </div>
                                        
                                        <div className="space-y-2">
                                            {record ? (
                                                <div className="flex flex-col gap-2">
                                                    <div className="grid grid-cols-2 gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-900 rounded-xl border dark:border-slate-700">
                                                        <div className="border-r dark:border-slate-800 pr-2 flex items-center justify-between">
                                                            <div>
                                                                <p className="text-[7px] font-black text-slate-400 uppercase">In Time</p>
                                                                <p className="text-[10px] font-black text-primary">{new Date(record.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                                            </div>
                                                            {record.location && (
                                                                <a 
                                                                    href={`https://www.google.com/maps?q=${record.location.lat},${record.location.lng}`} 
                                                                    target="_blank" 
                                                                    rel="noopener noreferrer"
                                                                    className="text-primary hover:text-primary-hover transition-colors ml-1"
                                                                    title="View check-in location"
                                                                >
                                                                    <i className="fas fa-location-dot text-[10px]"></i>
                                                                </a>
                                                            )}
                                                        </div>
                                                        <div className="pl-1 flex items-center justify-between">
                                                            <div>
                                                                <p className="text-[7px] font-black text-slate-400 uppercase">Out Time</p>
                                                                <p className={`text-[10px] font-black ${record.checkOut ? 'text-indigo-500' : 'text-slate-300 italic'}`}>
                                                                    {record.checkOut ? new Date(record.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--'}
                                                                </p>
                                                            </div>
                                                            {record.checkOut && record.checkOutLocation && (
                                                                <a 
                                                                    href={`https://www.google.com/maps?q=${record.checkOutLocation.lat},${record.checkOutLocation.lng}`} 
                                                                    target="_blank" 
                                                                    rel="noopener noreferrer"
                                                                    className="text-indigo-500 hover:text-indigo-600 transition-colors ml-1"
                                                                    title="View check-out location"
                                                                >
                                                                    <i className="fas fa-location-dot text-[10px]"></i>
                                                                </a>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="grid grid-cols-3 gap-1">
                                                        <button onClick={() => handleMarkAttendanceAdmin(staff, AttendanceStatus.PRESENT)} className={`py-2 rounded-lg text-[8px] font-black uppercase border transition-all ${record.status === AttendanceStatus.PRESENT ? 'bg-emerald-600 border-emerald-600 text-white shadow-lg' : 'bg-white text-slate-400'}`}>Present</button>
                                                        <button onClick={() => handleMarkAttendanceAdmin(staff, AttendanceStatus.LATE)} className={`py-2 rounded-lg text-[8px] font-black uppercase border transition-all ${record.status === AttendanceStatus.LATE ? 'bg-amber-500 border-amber-500 text-white shadow-lg' : 'bg-white text-slate-400'}`}>Late</button>
                                                        <button onClick={() => handleMarkAttendanceAdmin(staff, AttendanceStatus.ABSENT)} className={`py-2 rounded-lg text-[8px] font-black uppercase border transition-all ${record.status === AttendanceStatus.ABSENT ? 'bg-rose-500 border-rose-500 text-white shadow-lg' : 'bg-white text-slate-400'}`}>Absent</button>
                                                    </div>
                                                    <button 
                                                        onClick={() => setSalaryUser(staff)}
                                                        className="w-full py-2.5 mt-1 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 font-black text-[9px] uppercase hover:bg-indigo-600 hover:text-white transition-all tracking-widest flex items-center justify-center gap-2 border border-indigo-100 dark:border-indigo-900/50"
                                                    >
                                                        <i className="fas fa-coins"></i> Salary Structure
                                                    </button>
                                                </div>
                                            ) : todayLeave ? (
                                                <div className="space-y-2">
                                                    <div className="py-5 rounded-xl bg-cyan-50 dark:bg-cyan-900/30 text-cyan-600 dark:text-cyan-400 border border-cyan-100 dark:border-cyan-800 text-center">
                                                        <p className="font-black text-[10px] uppercase tracking-widest mb-1"><i className="fas fa-plane-departure"></i> On Leave</p>
                                                        <p className="text-[8px] font-bold text-cyan-500/70 uppercase">
                                                            {todayLeave.status === LeaveStatus.PENDING ? '(Pending) ' : ''}{todayLeave.type}
                                                        </p>
                                                    </div>
                                                    <button 
                                                        onClick={() => setSalaryUser(staff)}
                                                        className="w-full py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-400 font-black text-[9px] uppercase hover:bg-indigo-600 hover:text-white transition-all tracking-widest flex items-center justify-center gap-2 border border-slate-100 dark:border-slate-700"
                                                    >
                                                        <i className="fas fa-coins"></i> Salary Structure
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="space-y-2">
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <button onClick={() => handleMarkAttendanceAdmin(staff, AttendanceStatus.PRESENT)} className="py-4 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-400 font-black text-[9px] uppercase hover:bg-emerald-50 hover:text-emerald-600 transition-all tracking-widest">Mark Present</button>
                                                        <button onClick={() => handleMarkAttendanceAdmin(staff, AttendanceStatus.ABSENT)} className="py-4 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-400 font-black text-[9px] uppercase hover:bg-rose-50 hover:text-rose-600 transition-all tracking-widest">Mark Absent</button>
                                                    </div>
                                                    <button 
                                                        onClick={() => setSalaryUser(staff)}
                                                        className="w-full py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-400 font-black text-[9px] uppercase hover:bg-indigo-600 hover:text-white transition-all tracking-widest flex items-center justify-center gap-2 border border-slate-100 dark:border-slate-700"
                                                    >
                                                        <i className="fas fa-coins"></i> Salary Structure
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="max-w-2xl mx-auto bg-white dark:bg-slate-800 p-12 rounded-[50px] shadow-2xl border border-slate-100 dark:border-slate-700 text-center flex flex-col items-center gap-10">
                            {!isDayComplete ? (
                                <>
                                    <div className="space-y-4">
                                        <div className={`w-24 h-24 rounded-full flex items-center justify-center text-4xl mx-auto mb-6 ${isOutMode ? 'bg-indigo-50 text-indigo-500' : 'bg-primary/10 text-primary'}`}>
                                            <i className={`fas ${isOutMode ? 'fa-door-open' : 'fa-shield-halved'}`}></i>
                                        </div>
                                        <h3 className="text-3xl font-black text-slate-800 dark:text-white uppercase tracking-tighter">
                                            {isOutMode ? 'Home Time Check-Out' : 'Arrival Check-In'}
                                        </h3>
                                        <p className="text-slate-500 dark:text-slate-400 font-bold uppercase tracking-widest text-[10px] max-w-sm">
                                            {isOutMode ? 'Log your departure time to complete your attendance record for today.' : 'Face verification and GPRS positioning are required for authorized presence reporting.'}
                                        </p>
                                        
                                        <div className="flex items-center justify-center gap-4 py-4">
                                            <div className={`w-3 h-3 rounded-full ${todayRecord ? 'bg-emerald-500' : 'bg-slate-200'}`}></div>
                                            <div className={`h-1 w-12 rounded-full ${todayRecord ? 'bg-emerald-500' : 'bg-slate-100'}`}></div>
                                            <div className={`w-3 h-3 rounded-full ${isDayComplete ? 'bg-emerald-500' : 'bg-slate-200'}`}></div>
                                        </div>
                                    </div>

                                    {!capturedPhoto ? (
                                        <button onClick={() => setShowCamera(true)} className={`text-white font-black px-16 py-6 rounded-[30px] shadow-2xl active:scale-95 transition-all uppercase tracking-[0.2em] text-sm flex items-center gap-4 ${isOutMode ? 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/30' : 'bg-primary hover:bg-primary-hover shadow-primary/30'}`}>
                                            <i className="fas fa-camera text-xl"></i>
                                            {isOutMode ? 'Proceed to Out-Punch' : 'Start In-Punch'}
                                        </button>
                                    ) : (
                                        <div className="w-full space-y-6 animate-in zoom-in-95">
                                            <div className={`relative w-40 h-40 mx-auto rounded-3xl overflow-hidden border-4 shadow-2xl ${isOutMode ? 'border-indigo-500 shadow-indigo-500/20' : 'border-emerald-500 shadow-emerald-500/20'}`}>
                                                <img src={capturedPhoto} className="w-full h-full object-cover mirror" alt="" />
                                                <div className={`absolute inset-0 flex items-center justify-center ${isOutMode ? 'bg-indigo-500/10' : 'bg-emerald-500/10'}`}>
                                                    <i className={`fas ${isOutMode ? 'fa-sign-out' : 'fa-check-circle'} text-white text-4xl`}></i>
                                                </div>
                                            </div>
                                            
                                            <div className={`p-4 rounded-2xl flex items-center justify-center gap-3 transition-all ${locationStatus === 'success' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-50 text-slate-400'}`}>
                                                <i className={`fas ${locationStatus === 'fetching' ? 'fa-spinner fa-spin' : 'fa-location-dot'}`}></i>
                                                <span className="text-[10px] font-black uppercase tracking-widest">
                                                    {locationStatus === 'fetching' ? 'Acquiring GPS Signal...' : 
                                                     locationStatus === 'success' ? 'GPRS Coordinates Identified' : 
                                                     locationStatus === 'failed' ? 'GPS Signal Blocked' : 'Waiting for GPS'}
                                                </span>
                                            </div>

                                            <button onClick={handleSelfPunch} disabled={isPunching || locationStatus !== 'success'} className={`w-full text-white font-black py-6 rounded-[30px] shadow-2xl active:scale-95 transition-all uppercase tracking-[0.2em] text-xs disabled:opacity-30 ${isOutMode ? 'bg-indigo-600 shadow-indigo-600/20' : 'bg-emerald-600 shadow-emerald-600/20'}`}>
                                                {isOutMode ? 'Confirm Day Closing' : 'Confirm Presence Protocol'}
                                            </button>
                                        </div>
                                    )}
                                </>
                            ) : (
                                <div className="space-y-8 animate-in zoom-in-95">
                                    <div className="w-32 h-32 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 text-5xl mx-auto shadow-inner">
                                        <i className="fas fa-check-double"></i>
                                    </div>
                                    <div>
                                        <h3 className="text-3xl font-black text-slate-800 dark:text-white uppercase tracking-tighter">Day Complete</h3>
                                        <p className="text-slate-500 dark:text-slate-400 font-bold uppercase tracking-widest text-[10px] mt-2">Both arrival and departure punches have been verified.</p>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4 w-full">
                                        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900 rounded-2xl border dark:border-slate-700">
                                            <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest">In-Stamp</p>
                                            <p className="text-sm font-mono font-black text-primary uppercase mt-1">
                                                {new Date(todayRecord?.checkIn || '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                            </p>
                                        </div>
                                        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900 rounded-2xl border dark:border-slate-700">
                                            <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest">Out-Stamp</p>
                                            <p className="text-sm font-mono font-black text-indigo-500 uppercase mt-1">
                                                {new Date(todayRecord?.checkOut || '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            ) : activeSubTab === 'history' ? (
                <div className="space-y-10 animate-in fade-in duration-500 pb-20">
                    <div className="flex flex-wrap items-center justify-center gap-6 bg-white dark:bg-slate-800 p-10 rounded-[45px] shadow-2xl border border-slate-100 dark:border-slate-700">
                        <div className="flex flex-col gap-1">
                            <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">Timeline Start</label>
                            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black outline-none focus:border-primary transition-all text-sm" />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">Timeline End</label>
                            <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black outline-none focus:border-primary transition-all text-sm" />
                        </div>
                        <div className="flex items-end gap-3 pt-5">
                            <button onClick={handleExportCSV} className="bg-emerald-600 text-white font-black px-8 py-4 rounded-2xl shadow-xl hover:bg-emerald-700 transition-all flex items-center gap-2 uppercase tracking-widest text-[10px]">
                                <i className="fas fa-file-excel"></i> Export CSV
                            </button>
                            <button onClick={handleExportPDF} disabled={isGeneratingPDF} className="bg-rose-600 text-white font-black px-8 py-4 rounded-2xl shadow-xl hover:bg-rose-700 transition-all flex items-center gap-2 uppercase tracking-widest text-[10px] disabled:opacity-50">
                                <i className={isGeneratingPDF ? "fas fa-spinner fa-spin" : "fas fa-file-pdf"}></i> {isGeneratingPDF ? 'Compiling Visuals...' : 'PDF Visual Ledger'}
                            </button>
                        </div>
                    </div>

                    <div className="bg-white dark:bg-slate-800 rounded-[45px] shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-700">
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-700">
                                <thead className="bg-slate-50/50 dark:bg-slate-900/50">
                                    <tr>
                                        <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest cursor-pointer hover:text-primary transition-colors select-none" onClick={toggleNameSort}>
                                            <div className="flex items-center gap-2">
                                                Personnel Identity
                                                <i className={`fas ${nameSortOrder === 'asc' ? 'fa-sort-alpha-down' : nameSortOrder === 'desc' ? 'fa-sort-alpha-up' : 'fa-sort'} text-[12px] opacity-60`}></i>
                                            </div>
                                        </th>
                                        <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">In-Evidence</th>
                                        <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Out-Evidence</th>
                                        <th className="px-8 py-6 text-center text-[10px] font-black uppercase text-slate-400 tracking-widest">Status</th>
                                        <th className="px-8 py-6 text-right text-[10px] font-black uppercase text-slate-400 tracking-widest">Hub</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {historyData.map(r => (
                                        <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20 transition-colors group">
                                            <td className="px-8 py-6">
                                                <div className="flex items-center gap-4">
                                                    <div className="w-10 h-10 rounded-xl overflow-hidden border dark:border-slate-700 shadow-sm">
                                                        <img src={r.photo || `https://ui-avatars.com/api/?name=${encodeURIComponent(r.userName)}&background=random`} className="w-full h-full object-cover" alt="" />
                                                    </div>
                                                    <div>
                                                        <p className="font-black text-slate-800 dark:text-white uppercase text-xs tracking-tight">{r.userName}</p>
                                                        <p className="text-[9px] font-bold text-slate-400 uppercase mt-0.5">{r.date}</p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-8 py-6">
                                                <div className="flex items-center gap-3">
                                                    {r.photo && <img src={r.photo} className="w-10 h-10 rounded-lg object-cover border-2 border-white shadow-md" alt="In" />}
                                                    <p className="text-[9px] font-bold text-primary uppercase">{new Date(r.checkIn).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</p>
                                                </div>
                                            </td>
                                            <td className="px-8 py-6">
                                                {r.checkOut ? (
                                                    <div className="flex items-center gap-3">
                                                        {r.checkOutPhoto && <img src={r.checkOutPhoto} className="w-10 h-10 rounded-lg object-cover border-2 border-white shadow-md" alt="Out" />}
                                                        <p className="text-[9px] font-bold text-indigo-500 uppercase">{new Date(r.checkOut).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</p>
                                                    </div>
                                                ) : (
                                                    <span className="text-[9px] font-black text-slate-300 uppercase italic">On Duty</span>
                                                )}
                                            </td>
                                            <td className="px-8 py-6 text-center">
                                                <span className={`px-4 py-1.5 rounded-full text-[9px] font-black uppercase tracking-widest ${
                                                    r.status === AttendanceStatus.PRESENT ? 'bg-emerald-100 text-emerald-600' :
                                                    r.status === AttendanceStatus.LATE ? 'bg-amber-100 text-amber-600' :
                                                    r.status === AttendanceStatus.HOLIDAY ? 'bg-indigo-100 text-indigo-600' :
                                                    'bg-rose-100 text-rose-600'
                                                }`}>{r.status}</span>
                                            </td>
                                            <td className="px-8 py-6 text-right opacity-40 group-hover:opacity-100 transition-opacity">
                                                {isAdmin && (
                                                    <div className="flex justify-end gap-1">
                                                        <button onClick={() => setEditingRecord(r)} className="p-2 text-primary hover:bg-primary/10 rounded-lg transition" title="Modify Record"><i className="fas fa-edit"></i></button>
                                                        <button onClick={() => { if(confirm('Delete record?')) setAttendance(prev => prev.filter(att => att.id !== r.id)) }} className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition" title="Purge Record"><i className="fas fa-trash-alt"></i></button>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            ) : activeSubTab === 'register' ? (
                <div className="space-y-10 animate-in fade-in duration-500 pb-20">
                    <div className="bg-white dark:bg-slate-800 p-10 rounded-[45px] shadow-2xl border border-slate-100 dark:border-slate-700">
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-end">
                            <div className="flex flex-col gap-1">
                                <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">Select Employee</label>
                                <select value={selectedEmployeeId} onChange={e => setSelectedEmployeeId(e.target.value)} className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black outline-none focus:border-primary transition-all text-sm">
                                    <option value="">All Personnel (Monthly Matrix)</option>
                                    {staffMembers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </select>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">Month</label>
                                <select value={selectedMonth} onChange={e => setSelectedMonth(parseInt(e.target.value))} className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black outline-none focus:border-primary transition-all text-sm">
                                    {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => (
                                        <option key={m} value={i}>{m}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">Year</label>
                                <select value={selectedYear} onChange={e => setSelectedYear(parseInt(e.target.value))} className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black outline-none focus:border-primary transition-all text-sm">
                                    {[2022, 2023, 2024, 2025, 2026].map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                            </div>
                            <div className="flex gap-3">
                                <button onClick={() => !selectedEmployeeId ? handleExportMatrixCSV() : handleExportMonthlyRegisterCSV()} disabled={!selectedEmployeeId ? matrixData.length === 0 : registerData.length === 0} className="bg-emerald-600 text-white font-black px-6 py-4 rounded-2xl shadow-xl hover:bg-emerald-700 transition-all flex items-center justify-center gap-2 uppercase tracking-widest text-[9px] disabled:opacity-50 h-[58px] flex-1">
                                    <i className="fas fa-file-excel"></i> CSV
                                </button>
                                <button onClick={() => !selectedEmployeeId ? handleExportMatrixPDF() : handleExportMonthlyRegisterPDF()} disabled={(!selectedEmployeeId ? matrixData.length === 0 : registerData.length === 0) || isGeneratingPDF} className="bg-rose-600 text-white font-black px-6 py-4 rounded-2xl shadow-xl hover:bg-rose-700 transition-all flex items-center justify-center gap-2 uppercase tracking-widest text-[9px] disabled:opacity-50 h-[58px] flex-1">
                                    <i className="fas fa-file-pdf"></i> PDF
                                </button>
                                {selectedEmployeeId && (
                                    <button 
                                        onClick={handleExportSalarySlipPDF} 
                                        disabled={isGeneratingPDF} 
                                        className="bg-indigo-600 text-white font-black px-6 py-4 rounded-2xl shadow-xl hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 uppercase tracking-widest text-[9px] h-[58px] flex-1 animate-in slide-in-from-right duration-300"
                                    >
                                        <i className="fas fa-file-invoice-dollar"></i> Salary Slip
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {selectedEmployeeId ? (
                        <div className="space-y-8">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                {(() => {
                                    const summary = registerData.reduce((acc, day) => {
                                        if (day.record) {
                                            if (day.record.status === AttendanceStatus.PRESENT) acc.present++;
                                            else if (day.record.status === AttendanceStatus.LATE) acc.late++;
                                            else if (day.record.status === AttendanceStatus.ABSENT) acc.absent++;
                                            else if (day.record.status === AttendanceStatus.HOLIDAY) acc.holiday++;
                                            else if (day.record.status === AttendanceStatus.ON_LEAVE) acc.leave = (acc.leave || 0) + 1;
                                        } else if (day.isPast) {
                                            acc.absent++;
                                        }
                                        return acc;
                                    }, { present: 0, late: 0, absent: 0, holiday: 0, leave: 0 });

                                    return (
                                        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                                            <div className="bg-white dark:bg-slate-800 p-6 rounded-[35px] shadow-xl border border-emerald-500/10 text-center">
                                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Present Days</p>
                                                <p className="text-3xl font-black text-emerald-500">{summary.present}</p>
                                            </div>
                                            <div className="bg-white dark:bg-slate-800 p-6 rounded-[35px] shadow-xl border-amber-500/10 text-center">
                                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Late Arrivals</p>
                                                <p className="text-3xl font-black text-amber-500">{summary.late}</p>
                                            </div>
                                            <div className="bg-white dark:bg-slate-800 p-6 rounded-[35px] shadow-xl border-rose-500/10 text-center">
                                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Absent Days</p>
                                                <p className="text-3xl font-black text-rose-500">{summary.absent}</p>
                                            </div>
                                            <div className="bg-white dark:bg-slate-800 p-6 rounded-[35px] shadow-xl border-indigo-500/10 text-center">
                                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Holidays</p>
                                                <p className="text-3xl font-black text-indigo-500">{summary.holiday}</p>
                                            </div>
                                            <div className="bg-white dark:bg-slate-800 p-6 rounded-[35px] shadow-xl border-cyan-500/10 text-center">
                                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">On Leave</p>
                                                <p className="text-3xl font-black text-cyan-500">{summary.leave}</p>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>

                            <div className="bg-white dark:bg-slate-800 rounded-[45px] shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-700">
                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-700">
                                        <thead className="bg-slate-50/50 dark:bg-slate-900/50">
                                            <tr>
                                                <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Date</th>
                                                <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Status</th>
                                                <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Punch In</th>
                                                <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Punch Out</th>
                                                <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Notes</th>
                                                {isAdmin && <th className="px-8 py-6 text-right text-[10px] font-black uppercase text-slate-400 tracking-widest">Actions</th>}
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {registerData.map(day => (
                                                <tr key={day.date} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20 transition-colors">
                                                    <td className="px-8 py-4">
                                                        <p className="font-black text-slate-800 dark:text-white uppercase text-xs tracking-tight">
                                                            {day.date.split('-')[2]} {new Date(day.date).toLocaleDateString('en-US', { weekday: 'short' })}
                                                        </p>
                                                    </td>
                                                    <td className="px-8 py-4">
                                                        {day.record ? (
                                                            <span className={`px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest ${
                                                                day.record.status === AttendanceStatus.PRESENT ? 'bg-emerald-100 text-emerald-600' :
                                                                day.record.status === AttendanceStatus.LATE ? 'bg-amber-100 text-amber-600' :
                                                                day.record.status === AttendanceStatus.HOLIDAY ? 'bg-indigo-100 text-indigo-600' :
                                                                day.record.status === AttendanceStatus.ON_LEAVE ? 'bg-cyan-100 text-cyan-600' :
                                                                'bg-rose-100 text-rose-600'
                                                            }`}>{day.record.status}</span>
                                                        ) : day.isPast ? (
                                                            <span className="px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest bg-rose-100 text-rose-600">ABSENT</span>
                                                        ) : (
                                                            <span className="px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest bg-slate-100 text-slate-400">PENDING</span>
                                                        )}
                                                    </td>
                                                    <td className="px-8 py-4">
                                                        <p className="text-[10px] font-bold text-slate-500 uppercase">
                                                            {day.record ? new Date(day.record.checkIn).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : '--:--'}
                                                        </p>
                                                    </td>
                                                    <td className="px-8 py-4">
                                                        <p className="text-[10px] font-bold text-slate-500 uppercase">
                                                            {day.record?.checkOut ? new Date(day.record.checkOut).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : '--:--'}
                                                        </p>
                                                    </td>
                                                    <td className="px-8 py-4">
                                                        <p className="text-[9px] font-medium text-slate-400 italic truncate max-w-[150px]">
                                                            {day.record?.notes || '--'}
                                                        </p>
                                                    </td>
                                                    {isAdmin && (
                                                        <td className="px-8 py-4 text-right">
                                                            {day.record ? (
                                                                <button 
                                                                    onClick={() => setEditingRecord(day.record || null)} 
                                                                    className="p-2 text-primary hover:bg-primary/10 rounded-lg transition"
                                                                    title="Edit Record"
                                                                >
                                                                    <i className="fas fa-edit"></i>
                                                                </button>
                                                            ) : (
                                                                <button 
                                                                    onClick={() => {
                                                                        const employee = staffMembers.find(s => s.id === selectedEmployeeId);
                                                                        if (employee) {
                                                                            setEditingRecord({
                                                                                id: `NEW-${Date.now()}`,
                                                                                userId: employee.id,
                                                                                userName: employee.name,
                                                                                date: day.date,
                                                                                checkIn: new Date(`${day.date}T09:00:00`).toISOString(),
                                                                                status: AttendanceStatus.PRESENT,
                                                                                notes: 'Manual Admin Entry'
                                                                            });
                                                                        }
                                                                    }} 
                                                                    className="p-2 text-emerald-500 hover:bg-emerald-50 rounded-lg transition"
                                                                    title="Add Manual Entry"
                                                                >
                                                                    <i className="fas fa-plus-circle"></i>
                                                                </button>
                                                            )}
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-8 animate-in fade-in duration-500">
                            <div className="bg-white dark:bg-slate-800 rounded-[45px] shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-700">
                                <div className="overflow-x-auto">
                                    <table className="min-w-max w-full divide-y divide-slate-100 dark:divide-slate-700">
                                        <thead className="bg-slate-50/50 dark:bg-slate-900/50">
                                            <tr>
                                                <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-900 px-6 py-4 text-left border-r dark:border-slate-700">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Personnel</span>
                                                        <button 
                                                            onClick={() => setMatrixSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')} 
                                                            className="text-slate-400 hover:text-primary transition-colors p-1 bg-slate-100 dark:bg-slate-800 rounded shadow-sm"
                                                            title={`Sort ${matrixSortOrder === 'asc' ? 'Z to A' : 'A to Z'}`}
                                                        >
                                                            <i className={`fas ${matrixSortOrder === 'asc' ? 'fa-sort-alpha-down' : 'fa-sort-alpha-up'}`}></i>
                                                        </button>
                                                    </div>
                                                </th>
                                                {Array.from({ length: new Date(selectedYear, selectedMonth + 1, 0).getDate() }).map((_, i) => (
                                                    <th key={i} className="px-3 py-4 text-center text-[10px] font-black uppercase text-slate-400 tracking-widest min-w-[40px]">
                                                        {i + 1}
                                                    </th>
                                                ))}
                                                <th className="px-6 py-4 text-center text-[10px] font-black text-emerald-500 uppercase tracking-widest">P</th>
                                                <th className="px-6 py-4 text-center text-[10px] font-black text-amber-500 uppercase tracking-widest">L</th>
                                                <th className="px-6 py-4 text-center text-[10px] font-black text-rose-500 uppercase tracking-widest">A</th>
                                                <th className="px-6 py-4 text-center text-[10px] font-black text-cyan-500 uppercase tracking-widest">LV</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {matrixData.map((row, idx) => (
                                                <tr key={row.staff.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20 transition-colors">
                                                    <td className="sticky left-0 z-10 bg-white dark:bg-slate-800 group-hover:bg-slate-50 dark:group-hover:bg-slate-900/80 px-6 py-3 border-r dark:border-slate-700 transition-colors">
                                                        <div className="flex items-center gap-3 w-56">
                                                            <span className="font-black text-slate-400 text-[10px] w-4 text-right shrink-0">{idx + 1}.</span>
                                                            <div className="w-8 h-8 rounded-lg overflow-hidden border dark:border-slate-700 shadow-sm shrink-0">
                                                                <img src={row.staff.photo || `https://ui-avatars.com/api/?name=${encodeURIComponent(row.staff.name)}`} className="w-full h-full object-cover" alt="" />
                                                            </div>
                                                            <p className="font-black text-slate-800 dark:text-white uppercase text-[10px] tracking-tight truncate">{row.staff.name}</p>
                                                        </div>
                                                    </td>
                                                    {row.row.map((day, i) => (
                                                        <td key={i} className="px-2 py-3 text-center border-r border-slate-50 dark:border-slate-800/50">
                                                            <span className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-[9px] font-black ${
                                                                day.status === AttendanceStatus.PRESENT ? 'bg-emerald-100 text-emerald-600' :
                                                                day.status === AttendanceStatus.LATE ? 'bg-amber-100 text-amber-600' :
                                                                day.status === AttendanceStatus.HOLIDAY ? 'bg-indigo-100 text-indigo-600' :
                                                                day.status === AttendanceStatus.ON_LEAVE ? 'bg-cyan-100 text-cyan-600' :
                                                                day.status === 'PENDING' ? 'text-slate-300' :
                                                                'bg-rose-100 text-rose-600'
                                                            }`}>
                                                                {day.status === AttendanceStatus.PRESENT ? 'P' : 
                                                                 day.status === AttendanceStatus.LATE ? 'L' : 
                                                                 day.status === AttendanceStatus.HOLIDAY ? 'H' : 
                                                                 day.status === AttendanceStatus.ON_LEAVE ? 'LV' : 
                                                                 day.status === 'PENDING' ? '-' : 'A'}
                                                            </span>
                                                        </td>
                                                    ))}
                                                    <td className="px-6 py-3 text-center font-black text-emerald-500 text-[11px] bg-emerald-50/30 dark:bg-emerald-900/10 border-l dark:border-slate-700">{row.summary.present}</td>
                                                    <td className="px-6 py-3 text-center font-black text-amber-500 text-[11px] bg-amber-50/30 dark:bg-amber-900/10 border-l dark:border-slate-700">{row.summary.late}</td>
                                                    <td className="px-6 py-3 text-center font-black text-rose-500 text-[11px] bg-rose-50/30 dark:bg-rose-900/10 border-l dark:border-slate-700">{row.summary.absent}</td>
                                                    <td className="px-6 py-3 text-center font-black text-cyan-500 text-[11px] bg-cyan-50/30 dark:bg-cyan-900/10 border-l dark:border-slate-700">{row.summary.leave || 0}</td>
                                                </tr>
                                            ))}
                                            {matrixData.length === 0 && (
                                                <tr>
                                                    <td colSpan={35} className="px-6 py-12 text-center text-slate-400 font-bold uppercase tracking-widest text-[10px]">No personnel found for this period.</td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            ) : null}


            {/* Admin Modification Hub */}
            {editingRecord && (
                <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex justify-center items-center z-[250] p-4 overflow-y-auto">
                    <div className="bg-white dark:bg-slate-900 rounded-[45px] shadow-2xl w-full max-w-lg modal-content overflow-hidden border border-white/10 my-auto">
                        <header className="p-8 border-b dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 flex justify-between items-center">
                            <div>
                                <h3 className="text-2xl font-black uppercase tracking-tighter text-slate-800 dark:text-white">Admin override</h3>
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">Personnel: {editingRecord.userName}</p>
                            </div>
                            <button onClick={() => setEditingRecord(null)} className="text-slate-400 hover:text-red-500 text-3xl transition-all">&times;</button>
                        </header>
                        
                        <form onSubmit={handleUpdateRecord} className="p-8 space-y-6">
                            <div className="grid grid-cols-1 gap-4">
                                <div>
                                    <label className="text-[9px] font-black uppercase text-slate-400 mb-2 block tracking-widest">Shift Date</label>
                                    <input name="editDate" type="date" defaultValue={editingRecord.date} required className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none" />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[9px] font-black uppercase text-slate-400 mb-2 block tracking-widest">In Time</label>
                                        <input name="editInTime" type="time" defaultValue={new Date(editingRecord.checkIn).toLocaleTimeString('it-IT').slice(0, 5)} required className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none" />
                                    </div>
                                    <div>
                                        <label className="text-[9px] font-black uppercase text-slate-400 mb-2 block tracking-widest">Out Time</label>
                                        <input name="editOutTime" type="time" defaultValue={editingRecord.checkOut ? new Date(editingRecord.checkOut).toLocaleTimeString('it-IT').slice(0, 5) : ''} className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none" />
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="text-[9px] font-black uppercase text-slate-400 mb-2 block tracking-widest">Presence State</label>
                                <select name="editStatus" defaultValue={editingRecord.status} className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none">
                                    {Object.values(AttendanceStatus).map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>

                            <button type="submit" className="w-full bg-primary text-white font-black py-5 rounded-2xl shadow-xl hover:bg-primary-hover active:scale-95 transition-all uppercase tracking-[0.2em] text-xs flex items-center justify-center gap-3">
                                <i className="fas fa-cloud-upload"></i> Commit database changes
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* Salary Structure Configuration */}
            {salaryUser && isAdmin && (
                <SalaryStructureModal 
                    user={salaryUser}
                    initialStructure={getSalaryStructure(salaryUser.id)}
                    onClose={() => setSalaryUser(null)}
                    onSave={(structure) => {
                        updateSalaryStructure(structure);
                        setSalaryUser(null);
                        logUserAction(realUser || user, `Payroll: Modified salary structure for ${salaryUser.name}.`);
                    }}
                />
            )}

            {activeSubTab === 'leaves' && (
                <div className="space-y-10 animate-in fade-in duration-500 pb-20">
                    <div className="bg-white dark:bg-slate-800 p-8 rounded-[45px] shadow-2xl border border-slate-100 dark:border-slate-700 flex flex-col md:flex-row gap-10">
                        <div className="md:w-1/3 flex flex-col justify-center">
                            <h3 className="text-2xl font-black text-slate-800 dark:text-white uppercase tracking-tighter">Apply for Leave</h3>
                            <p className="text-slate-500 dark:text-slate-400 mt-2 font-bold uppercase tracking-widest text-xs">Submit a formal request for time off</p>
                        </div>
                        <form onSubmit={handleApplyLeave} className="flex-1 space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="flex flex-col gap-1">
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">Leave Type</label>
                                    <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as LeaveType)} className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black outline-none focus:border-primary transition-all text-sm">
                                        {Object.values(LeaveType).map(lt => <option key={lt} value={lt}>{lt}</option>)}
                                    </select>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">Start Date</label>
                                    <input type="date" value={leaveStartDate} onChange={e => setLeaveStartDate(e.target.value)} required className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black outline-none focus:border-primary transition-all text-sm" />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">End Date</label>
                                    <input type="date" value={leaveEndDate} onChange={e => setLeaveEndDate(e.target.value)} required className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-black outline-none focus:border-primary transition-all text-sm" />
                                </div>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-4 mb-1">Reason</label>
                                <textarea value={leaveReason} onChange={e => setLeaveReason(e.target.value)} required placeholder="Provide a brief explanation..." className="p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl dark:bg-slate-900 font-bold outline-none focus:border-primary transition-all text-sm min-h-[100px] resize-none" />
                            </div>
                            <div className="flex justify-end">
                                <button type="submit" className="bg-primary text-white font-black px-10 py-4 rounded-2xl shadow-xl hover:bg-primary-hover transition-all flex items-center justify-center gap-2 uppercase tracking-[0.2em] text-xs h-[58px]">
                                    <i className="fas fa-paper-plane"></i> Submit Request
                                </button>
                            </div>
                        </form>
                    </div>

                    <div className="bg-white dark:bg-slate-800 rounded-[45px] shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-700">
                        <div className="p-6 md:p-10 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-slate-50 dark:bg-slate-900">
                            <h3 className="text-xl font-black text-slate-800 dark:text-white uppercase tracking-tighter flex items-center gap-3">
                                <i className="fas fa-history text-primary"></i> 
                                {isAdmin ? 'All Leave Requests' : 'My Leave History'}
                            </h3>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-700">
                                <thead className="bg-slate-50/50 dark:bg-slate-900/50">
                                    <tr>
                                        {isAdmin && <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Employee</th>}
                                        <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Leave Details</th>
                                        <th className="px-8 py-6 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest">Reason</th>
                                        <th className="px-8 py-6 text-center text-[10px] font-black uppercase text-slate-400 tracking-widest">Status</th>
                                        {isAdmin && <th className="px-8 py-6 text-right text-[10px] font-black uppercase text-slate-400 tracking-widest">Actions</th>}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {leaves.filter(l => isAdmin || l.userId === user?.id).map(leave => (
                                        <tr key={leave.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20 transition-colors">
                                            {isAdmin && (
                                                <td className="px-8 py-6">
                                                    <p className="font-black text-slate-800 dark:text-white uppercase text-xs tracking-tight">{leave.userName}</p>
                                                    <p className="text-[9px] font-bold text-slate-400 uppercase mt-0.5">Applied: {new Date(leave.appliedOn).toLocaleDateString()}</p>
                                                </td>
                                            )}
                                            <td className="px-8 py-6">
                                                <p className="font-bold text-primary text-xs uppercase mb-1"><span className="bg-primary/10 px-2 py-1 rounded">{leave.type}</span></p>
                                                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{leave.startDate} to {leave.endDate}</p>
                                            </td>
                                            <td className="px-8 py-6 max-w-[200px] truncate" title={leave.reason}>
                                                <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">{leave.reason}</p>
                                            </td>
                                            <td className="px-8 py-6 text-center">
                                                <span className={`px-4 py-1.5 rounded-full text-[9px] font-black uppercase tracking-widest ${
                                                    leave.status === LeaveStatus.APPROVED ? 'bg-emerald-100 text-emerald-600' :
                                                    leave.status === LeaveStatus.PENDING ? 'bg-amber-100 text-amber-600' :
                                                    'bg-rose-100 text-rose-600'
                                                }`}>
                                                    {leave.status}
                                                </span>
                                            </td>
                                            {isAdmin && (
                                                <td className="px-8 py-6 text-right">
                                                    {leave.status === LeaveStatus.PENDING && (
                                                        <div className="flex justify-end gap-2">
                                                            <button onClick={() => handleLeaveAction(leave.id, LeaveStatus.APPROVED)} className="bg-emerald-100 text-emerald-700 hover:bg-emerald-200 px-4 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all">Approve</button>
                                                            <button onClick={() => handleLeaveAction(leave.id, LeaveStatus.REJECTED)} className="bg-rose-100 text-rose-700 hover:bg-rose-200 px-4 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all">Reject</button>
                                                        </div>
                                                    )}
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                    {leaves.filter(l => isAdmin || l.userId === user?.id).length === 0 && (
                                        <tr>
                                            <td colSpan={isAdmin ? 5 : 4} className="px-8 py-16 text-center text-slate-400 font-bold uppercase tracking-widest text-xs">
                                                <i className="fas fa-folder-open text-4xl mb-4 opacity-50 block"></i>
                                                No Leave Records Found
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* Excel Attendance Import & Tally Modal */}
            {isImportModalOpen && (
                <AttendanceImportModal
                    onClose={() => setIsImportModalOpen(false)}
                    users={users}
                    attendance={attendance}
                    onApplyImport={handleApplyExcelImport}
                    defaultMonth={selectedMonth}
                    defaultYear={selectedYear}
                />
            )}

            {/* Compiled PDF Generator Overlay */}
            {isGeneratingPDF && (
                <div className="fixed inset-0 bg-slate-900/90 flex items-center justify-center z-[300] backdrop-blur-xl">
                    <div className="bg-white p-16 rounded-[60px] text-center space-y-8 shadow-2xl max-w-sm">
                        <div className="w-24 h-24 border-8 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
                        <div>
                            <h5 className="font-black text-2xl uppercase tracking-tighter text-slate-800">Compiling Visual Ledger</h5>
                            <p className="font-bold text-slate-400 uppercase tracking-[0.3em] text-[10px] mt-2">Embedding Photo Evidence...</p>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AttendanceManagement;
