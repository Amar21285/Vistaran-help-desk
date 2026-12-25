
import React, { useState } from 'react';
import { User, Role, UserStatus, Permission } from '../types';
import { logUserAction } from '../utils/auditLogger';

interface UserModalProps {
    userToEdit: User;
    currentUser: User;
    onClose: () => void;
    onSave: (user: User) => void;
    departments: string[];
    onAddDepartment?: (newDept: string) => void;
}

const UserModal: React.FC<UserModalProps> = ({ userToEdit, currentUser, onClose, onSave, departments, onAddDepartment }) => {
    const [name, setName] = useState(userToEdit.name);
    const [email, setEmail] = useState(userToEdit.email);
    const [role, setRole] = useState(userToEdit.role);
    const [department, setDepartment] = useState(userToEdit.department);
    const [status, setStatus] = useState(userToEdit.status);
    const [password, setPassword] = useState('');
    const [phone, setPhone] = useState(userToEdit.phone || '');
    const [whatsapp, setWhatsapp] = useState(userToEdit.whatsapp || '');
    const [employeeId, setEmployeeId] = useState(userToEdit.employeeId || '');
    const [designation, setDesignation] = useState(userToEdit.designation || '');
    const [shiftStart, setShiftStart] = useState(userToEdit.shiftStart || '09:30');
    const [shiftEnd, setShiftEnd] = useState(userToEdit.shiftEnd || '18:30');
    const [shiftHours, setShiftHours] = useState<number>(userToEdit.shiftHours || 9);
    const [shiftType, setShiftType] = useState<'Day' | 'Night' | 'Day/Night'>(userToEdit.shiftType || 'Day');
    const [graceMinutes, setGraceMinutes] = useState<number>(typeof userToEdit.graceMinutes === 'number' ? userToEdit.graceMinutes : 15);
    const [permissions, setPermissions] = useState<Permission[]>(userToEdit.permissions || []);
    const [showNewDeptInput, setShowNewDeptInput] = useState(false);
    const [newDeptName, setNewDeptName] = useState('');

    const handleCreateDept = () => {
        const trimmed = newDeptName.trim();
        if (!trimmed) return;
        const existing = departments.find(d => d.toLowerCase() === trimmed.toLowerCase());
        if (existing) {
            setDepartment(existing);
        } else {
            onAddDepartment?.(trimmed);
            setDepartment(trimmed);
        }
        setNewDeptName('');
        setShowNewDeptInput(false);
    };


    const isSelfEdit = currentUser.id === userToEdit.id;
    const isAdmin = currentUser.role === Role.ADMIN;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        
        const updatedUser: User = {
            ...userToEdit,
            name,
            email,
            phone,
            whatsapp,
            employeeId,
            designation,
            shiftStart: isAdmin ? shiftStart : userToEdit.shiftStart,
            shiftEnd: isAdmin ? shiftEnd : userToEdit.shiftEnd,
            shiftHours: isAdmin ? Number(shiftHours) || 9 : userToEdit.shiftHours,
            shiftType: isAdmin ? shiftType : userToEdit.shiftType,
            graceMinutes: isAdmin ? Math.max(0, Number(graceMinutes) || 0) : userToEdit.graceMinutes,
            // Only allow role, department, and status changes if the editor is an admin and not editing themselves
            role: isAdmin && !isSelfEdit ? role : userToEdit.role,
            department: isAdmin ? department : userToEdit.department,
            status: isAdmin && !isSelfEdit ? status : userToEdit.status,
            permissions: isAdmin && !isSelfEdit ? permissions : userToEdit.permissions,
        };

        if (password.trim() !== '' && isAdmin && !isSelfEdit) {
            updatedUser.password = password;
        }
        
        logUserAction(currentUser, `Updated profile for user '${userToEdit.name}'.`);
        onSave(updatedUser);
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-50 p-4 modal-backdrop">
            <div className="bg-white rounded-lg shadow-xl w-full max-w-lg modal-content">
                <form onSubmit={handleSubmit}>
                     <header className="p-4 border-b">
                        <h2 className="text-xl font-bold text-slate-800">Edit User Details</h2>
                    </header>
                    <main className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-600">Full Name *</label>
                                <input 
                                    type="text" 
                                    name="name" 
                                    value={name} 
                                    onChange={(e) => setName(e.target.value)} 
                                    required 
                                    className="mt-1 w-full p-2 border border-slate-300 rounded-md" 
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-600">Email Address *</label>
                                <input 
                                    type="email" 
                                    name="email" 
                                    value={email} 
                                    onChange={(e) => setEmail(e.target.value)} 
                                    required 
                                    className="mt-1 w-full p-2 border border-slate-300 rounded-md" 
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-600">Employee ID</label>
                                <input 
                                    type="text" 
                                    name="employeeId" 
                                    value={employeeId} 
                                    onChange={(e) => setEmployeeId(e.target.value)} 
                                    placeholder="EMP-12345" 
                                    className="mt-1 w-full p-2 border border-slate-300 rounded-md" 
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-600">Designation</label>
                                <input 
                                    type="text" 
                                    name="designation" 
                                    value={designation} 
                                    onChange={(e) => setDesignation(e.target.value)} 
                                    placeholder="Senior Engineer" 
                                    className="mt-1 w-full p-2 border border-slate-300 rounded-md" 
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-600">Phone Number</label>
                                <input 
                                    type="tel" 
                                    name="phone" 
                                    value={phone} 
                                    onChange={(e) => setPhone(e.target.value)} 
                                    placeholder="+91 98765 43210" 
                                    className="mt-1 w-full p-2 border border-slate-300 rounded-md" 
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-600">WhatsApp Number</label>
                                <input 
                                    type="tel" 
                                    name="whatsapp" 
                                    value={whatsapp} 
                                    onChange={(e) => setWhatsapp(e.target.value)} 
                                    placeholder="+91 98765 43210" 
                                    className="mt-1 w-full p-2 border border-slate-300 rounded-md" 
                                />
                            </div>
                        </div>
                        
                        {isAdmin && !isSelfEdit && (
                             <div>
                                <label className="block text-sm font-medium text-slate-600">New Password</label>
                                <input 
                                    type="password" 
                                    name="password" 
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="Leave blank to keep current password" 
                                    className="mt-1 w-full p-2 border border-slate-300 rounded-md" 
                                />
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                             <div>
                                <label className="block text-sm font-medium text-slate-600">Role</label>
                                {isAdmin && !isSelfEdit ? (
                                    <select 
                                        name="role" 
                                        value={role} 
                                        onChange={(e) => setRole(e.target.value as Role)} 
                                        required 
                                        className="mt-1 w-full p-2 border border-slate-300 rounded-md bg-white"
                                    >
                                        <option value={Role.USER}>User (Branch)</option>
                                        <option value={Role.STAFF}>Staff (Individual)</option>
                                        <option value={Role.TECHNICIAN}>Technician</option>
                                        <option value={Role.READ_ONLY}>Read-Only User</option>
                                        <option value={Role.ADMIN}>Admin</option>
                                    </select>
                                ) : (
                                    <input type="text" value={role} readOnly className="mt-1 w-full p-2 border border-slate-300 rounded-md bg-slate-100"/>
                                )}
                            </div>
                            <div>
                                <div className="flex items-center justify-between">
                                    <label className="block text-sm font-medium text-slate-600">Department / Distributor</label>
                                    {isAdmin && onAddDepartment && (
                                        <button
                                            type="button"
                                            onClick={() => setShowNewDeptInput(prev => !prev)}
                                            className="text-[11px] font-bold text-blue-600 hover:text-blue-700"
                                        >
                                            {showNewDeptInput ? 'Cancel' : '+ New Dept'}
                                        </button>
                                    )}
                                </div>
                                {isAdmin ? (
                                    <>
                                        <select 
                                            name="department" 
                                            value={department} 
                                            onChange={(e) => setDepartment(e.target.value)} 
                                            className="mt-1 w-full p-2 border border-slate-300 rounded-md bg-white"
                                        >
                                            {!departments.includes(department) && department && (
                                                <option value={department}>{department}</option>
                                            )}
                                            {departments.map(d => <option key={d} value={d}>{d}</option>)}
                                        </select>
                                        {showNewDeptInput && (
                                            <div className="mt-2 flex gap-2">
                                                <input
                                                    type="text"
                                                    value={newDeptName}
                                                    onChange={(e) => setNewDeptName(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter') {
                                                            e.preventDefault();
                                                            handleCreateDept();
                                                        }
                                                    }}
                                                    placeholder="New Distributor / Dept name"
                                                    className="flex-1 p-2 text-xs border border-blue-300 rounded-md outline-none focus:ring-2 focus:ring-blue-500"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={handleCreateDept}
                                                    className="px-3 py-1.5 text-xs font-bold bg-blue-600 text-white rounded-md hover:bg-blue-700"
                                                >
                                                    Add
                                                </button>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                     <input type="text" value={department} readOnly className="mt-1 w-full p-2 border border-slate-300 rounded-md bg-slate-100"/>
                                )}
                            </div>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-slate-600">Status</label>
                            {isAdmin && !isSelfEdit ? (
                                <select 
                                    name="status" 
                                    value={status} 
                                    onChange={(e) => setStatus(e.target.value as UserStatus)} 
                                    required 
                                    className="mt-1 w-full p-2 border border-slate-300 rounded-md bg-white"
                                >
                                    <option value={UserStatus.ACTIVE}>Active</option>
                                    <option value={UserStatus.INACTIVE}>Inactive</option>
                                </select>
                            ) : (
                                <input type="text" value={status} readOnly className="mt-1 w-full p-2 border border-slate-300 rounded-md bg-slate-100"/>
                            )}
                        </div>

                        {isAdmin && (
                            <div className="pt-4 border-t border-slate-100 space-y-3">
                                <div className="flex items-center justify-between">
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                        Shift Timing & Working Hours (Auto Late / OT)
                                    </label>
                                    <div className="flex gap-1">
                                        {[8, 10, 12].map(h => (
                                            <button
                                                key={h}
                                                type="button"
                                                onClick={() => setShiftHours(h)}
                                                className={`px-2 py-0.5 text-[10px] font-bold rounded border ${
                                                    shiftHours === h ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-600 border-slate-200'
                                                }`}
                                            >
                                                {h}h
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                    <div>
                                        <label className="block text-[11px] font-medium text-slate-500">Shift Start</label>
                                        <input
                                            type="time"
                                            value={shiftStart}
                                            onChange={e => setShiftStart(e.target.value)}
                                            className="mt-1 w-full p-2 text-xs border border-slate-300 rounded-md"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-medium text-slate-500">Shift End</label>
                                        <input
                                            type="time"
                                            value={shiftEnd}
                                            onChange={e => setShiftEnd(e.target.value)}
                                            className="mt-1 w-full p-2 text-xs border border-slate-300 rounded-md"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-medium text-slate-500">Shift Type</label>
                                        <select
                                            value={shiftType}
                                            onChange={e => setShiftType(e.target.value as 'Day' | 'Night' | 'Day/Night')}
                                            className="mt-1 w-full p-2 text-xs border border-slate-300 rounded-md bg-white"
                                        >
                                            <option value="Day">Day</option>
                                            <option value="Night">Night</option>
                                            <option value="Day/Night">Day/Night</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-medium text-slate-500">Duty Hours</label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={24}
                                            step={0.5}
                                            value={shiftHours}
                                            onChange={e => setShiftHours(Number(e.target.value) || 8)}
                                            className="mt-1 w-full p-2 text-xs border border-slate-300 rounded-md"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-medium text-slate-500">Grace (min)</label>
                                        <input
                                            type="number"
                                            min={0}
                                            max={120}
                                            value={graceMinutes}
                                            onChange={e => setGraceMinutes(Number(e.target.value) || 0)}
                                            className="mt-1 w-full p-2 text-xs border border-slate-300 rounded-md"
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {isAdmin && !isSelfEdit && (
                            <div className="pt-4 border-t border-slate-100 dark:border-slate-700">
                                <div className="flex justify-between items-center mb-4">
                                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 uppercase tracking-widest text-[10px]">Explicitly Granted Rights</label>
                                    <div className="flex gap-2">
                                        <button 
                                            type="button" 
                                            onClick={() => setPermissions(Object.values(Permission))} 
                                            className="text-[9px] font-black uppercase tracking-wider text-primary hover:text-primary-hover px-2 py-1 bg-primary/5 rounded-md border border-primary/10 transition-all"
                                        >
                                            Grant All
                                        </button>
                                        <button 
                                            type="button" 
                                            onClick={() => setPermissions([])} 
                                            className="text-[9px] font-black uppercase tracking-wider text-slate-400 hover:text-red-500 px-2 py-1 bg-slate-50 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 transition-all"
                                        >
                                            Clear All
                                        </button>
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {Object.values(Permission).map((perm) => (
                                        <label key={perm} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-all group">
                                            <div className="relative flex items-center">
                                                <input 
                                                    type="checkbox" 
                                                    checked={permissions.includes(perm)}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setPermissions([...permissions, perm]);
                                                        } else {
                                                            setPermissions(permissions.filter(p => p !== perm));
                                                        }
                                                    }}
                                                    className="w-5 h-5 rounded-lg border-2 border-slate-300 dark:border-slate-600 text-primary focus:ring-primary/20 transition-all cursor-pointer accent-primary"
                                                />
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 capitalize">{perm.replace(/_/g, ' ')}</span>
                                                <span className="text-[9px] text-slate-400 font-medium uppercase tracking-tight">Allow access to this feature</span>
                                            </div>
                                        </label>
                                    ))}
                                </div>
                                <p className="mt-4 text-[10px] text-amber-600 dark:text-amber-400 font-bold bg-amber-50 dark:bg-amber-900/20 p-3 rounded-xl border border-amber-100 dark:border-amber-900/30">
                                    <i className="fas fa-exclamation-triangle mr-2"></i>
                                    Note: Non-admins only have ticket creation and attendance rights by default. All other rights must be granted here.
                                </p>
                            </div>
                        )}
                    </main>
                    <footer className="p-4 bg-slate-50 border-t flex justify-end gap-2">
                        <button type="button" onClick={onClose} className="bg-slate-200 text-slate-700 font-semibold px-4 py-2 rounded-lg hover:bg-slate-300 transition">Cancel</button>
                        <button type="submit" className="bg-blue-600 text-white font-semibold px-4 py-2 rounded-lg hover:bg-blue-700 transition">Update User</button>
                    </footer>
                </form>
            </div>
        </div>
    );
};

export default UserModal;
