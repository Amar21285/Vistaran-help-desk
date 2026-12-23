import React from 'react';
import { User } from '../../types';

export type VhcsVariant = 'vhcs-wave' | 'vhcs-ribbon' | 'vhcs-classic' | 'vhcs-health';

interface VhcsCardProps {
    variant: VhcsVariant;
    user: User;
    empId: string;
    primaryColor: string;
    darkColor: string;
    accentColor?: string;
    companyName?: string;
    tagline?: string;
    customLogoUrl?: string;
    showQRCode?: boolean;
    showBarcode?: boolean;
    renderQR: (data: string, size: number, color: string) => React.ReactNode;
    renderBarcode: (value: string, color: string, width?: number, height?: number) => React.ReactNode;
}

/**
 * Vector emblem inspired by the uploaded Vistaran Health Care Services Pvt Ltd. logo
 * (blue/teal/green figure-V mark + crisp wordmark).
 */
export const VistaranBrandLogo: React.FC<{
    customLogoUrl?: string;
    darkText?: boolean;
    companySub?: string;
    compact?: boolean;
}> = ({ customLogoUrl, darkText = true, companySub = 'Health Care Services Pvt Ltd.', compact = false }) => {
    if (customLogoUrl) {
        return (
            <div className="flex flex-col items-center justify-center">
                <img src={customLogoUrl} alt="Company Logo" className={compact ? 'h-8 object-contain' : 'h-10 object-contain'} />
                <span className={`text-[7.5px] font-bold tracking-tight mt-0.5 ${darkText ? 'text-[#0B2D5C]' : 'text-blue-100'}`}>
                    {companySub}
                </span>
            </div>
        );
    }

    return (
        <div className="flex items-center justify-center gap-1.5">
            <svg width={compact ? 26 : 32} height={compact ? 24 : 28} viewBox="0 0 64 56" fill="none" xmlns="http://www.w3.org/2000/svg">
                {/* Left swooping blue arm */}
                <path d="M6 12C15 16 24 27 31 46C22 36 12 24 2 18L6 12Z" fill="#0077C8" />
                {/* Right swooping teal-green arm */}
                <path d="M58 10C47 16 37 29 31 50C40 36 51 22 62 15L58 10Z" fill="#00A651" />
                {/* Inner cyan accent swoosh */}
                <path d="M18 14C25 22 30 33 32 45C34 31 39 20 46 13C40 21 35 28 32 37C29 28 24 20 18 14Z" fill="#00AEEF" />
                {/* Center head dot */}
                <circle cx="32" cy="14" r="5" fill="#0B3B75" />
            </svg>
            <div className="text-left leading-none">
                <div className={`font-black tracking-tight ${compact ? 'text-[17px]' : 'text-[20px]'} ${darkText ? 'text-[#0B2D5C]' : 'text-white'}`}>
                    Vistaran
                </div>
                <div className={`text-[6.8px] font-bold tracking-tight mt-0.5 ${darkText ? 'text-[#0B2D5C]/85' : 'text-sky-200'}`}>
                    {companySub}
                </div>
            </div>
        </div>
    );
};

export const VhcsFrontCard: React.FC<VhcsCardProps> = ({
    variant,
    user,
    empId,
    primaryColor,
    darkColor,
    companyName = 'Vistaran Health Care Services Pvt Ltd.',
    tagline = 'Together for a Healthier Life',
    customLogoUrl,
    showQRCode = true,
    showBarcode = true,
    renderQR,
    renderBarcode,
}) => {
    const avatarUrl = user.photo || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=0B3B75&color=fff&size=256`;
    const jobId = `JOB-${(user.id || '001').replace(/\D/g, '').slice(-3).padStart(3, '0') || '101'}`;
    const qrData = `ID:${empId}|NAME:${user.name}|DEPT:${user.department}|ROLE:${user.role}`;

    const navy = darkColor || '#0B2D5C';
    const blue = primaryColor || '#0077C8';
    const green = variant === 'vhcs-health' ? '#4CAF50' : '#00AEEF';

    // Variant 2: Left Vertical Navy Ribbon
    if (variant === 'vhcs-ribbon') {
        return (
            <div className="w-[240px] h-[380px] rounded-[16px] overflow-hidden shadow-2xl bg-white relative flex border border-slate-200 select-none font-sans">
                {/* Left vertical ribbon */}
                <div
                    className="w-7 h-full flex items-center justify-center shrink-0 relative"
                    style={{ background: `linear-gradient(180deg, ${navy} 0%, ${blue} 100%)` }}
                >
                    <span
                        className="text-white text-[9.5px] font-bold tracking-wider whitespace-nowrap uppercase"
                        style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                    >
                        {companyName}
                    </span>
                </div>
                <div className="flex-1 flex flex-col justify-between items-center px-3 py-3 relative">
                    <div className="pt-1">
                        <VistaranBrandLogo customLogoUrl={customLogoUrl} compact />
                    </div>
                    <div className="flex flex-col items-center">
                        <div className="w-[92px] h-[102px] rounded-md overflow-hidden border-[2.5px] shadow-md bg-slate-100" style={{ borderColor: navy }}>
                            <img src={avatarUrl} alt={user.name} className="w-full h-full object-cover" />
                        </div>
                        <div
                            className="mt-3 px-4 py-1.5 rounded-md text-white font-black text-[13px] text-center shadow-sm w-[178px] truncate"
                            style={{ backgroundColor: navy }}
                        >
                            {user.name}
                        </div>
                        <p className="text-[10px] font-bold text-slate-800 mt-1 text-center leading-tight">
                            {user.designation || user.role}
                        </p>
                    </div>

                    <div className="w-full text-[9.5px] space-y-1 px-1 text-slate-700">
                        <div className="flex">
                            <span className="w-[68px] font-bold text-slate-900">Employee ID</span>
                            <span className="font-semibold truncate">: {empId}</span>
                        </div>
                        <div className="flex">
                            <span className="w-[68px] font-bold text-slate-900">Job ID</span>
                            <span className="font-semibold truncate">: {jobId}</span>
                        </div>
                        <div className="flex">
                            <span className="w-[68px] font-bold text-slate-900">Department</span>
                            <span className="font-semibold truncate">: {user.department || 'Staff'}</span>
                        </div>
                    </div>

                    {showBarcode && (
                        <div className="w-full flex justify-center py-0.5">
                            {renderBarcode(empId, '#0f172a', 1.25, 22)}
                        </div>
                    )}

                    <div
                        className="w-[calc(100%+24px)] -mx-3 -mb-3 py-2 text-center text-white text-[9px] font-bold italic"
                        style={{ background: `linear-gradient(90deg, ${navy} 0%, ${blue} 100%)` }}
                    >
                        {tagline}
                    </div>
                </div>
            </div>
        );
    }

    // Variant 3: Executive Deep Navy Header
    if (variant === 'vhcs-classic') {
        return (
            <div className="w-[240px] h-[380px] rounded-[16px] overflow-hidden shadow-2xl bg-white relative flex flex-col justify-between border border-slate-200 select-none font-sans">
                {/* Deep Navy Angled Header */}
                <div className="relative h-[108px] w-full flex flex-col items-center pt-4" style={{ backgroundColor: navy }}>
                    <VistaranBrandLogo customLogoUrl={customLogoUrl} darkText={false} compact />
                    <svg className="absolute -bottom-px left-0 w-full h-9" viewBox="0 0 240 40" preserveAspectRatio="none">
                        <path d="M0,40 L120,6 L240,40 Z" fill="#ffffff" />
                    </svg>
                </div>

                {/* Overlapping Photo */}
                <div className="flex flex-col items-center -mt-12 z-10 px-4">
                    <div className="w-[96px] h-[104px] rounded-lg overflow-hidden border-[3px] border-white shadow-lg bg-slate-100">
                        <img src={avatarUrl} alt={user.name} className="w-full h-full object-cover" />
                    </div>
                </div>

                {/* Full-width Navy Name Strip */}
                <div className="w-full py-2 px-3 text-center text-white mt-2 shadow-sm" style={{ backgroundColor: navy }}>
                    <p className="text-[14px] font-black leading-tight truncate">{user.name}</p>
                    <p className="text-[9.5px] font-semibold text-sky-200 truncate">{user.designation || user.role}</p>
                </div>

                {/* Details */}
                <div className="px-5 text-[10px] space-y-1 text-slate-700">
                    <div className="flex">
                        <span className="w-[74px] font-bold text-slate-900">Employee ID</span>
                        <span className="font-semibold truncate">: {empId}</span>
                    </div>
                    <div className="flex">
                        <span className="w-[74px] font-bold text-slate-900">Job ID</span>
                        <span className="font-semibold truncate">: {jobId}</span>
                    </div>
                    <div className="flex">
                        <span className="w-[74px] font-bold text-slate-900">Department</span>
                        <span className="font-semibold truncate">: {user.department || 'Staff'}</span>
                    </div>
                </div>

                {showBarcode && (
                    <div className="w-full flex justify-center px-4">
                        {renderBarcode(empId, '#0f172a', 1.3, 24)}
                    </div>
                )}

                <div
                    className="w-full py-2.5 text-center text-white text-[9.5px] font-bold italic"
                    style={{ background: `linear-gradient(90deg, ${navy} 0%, ${blue} 100%)` }}
                >
                    {tagline}
                </div>
            </div>
        );
    }

    // Variant 1 (`vhcs-wave`) & Variant 4 (`vhcs-health`)
    const isHealth = variant === 'vhcs-health';
    return (
        <div className="w-[240px] h-[380px] rounded-[16px] overflow-hidden shadow-2xl bg-white relative flex flex-col justify-between border border-slate-200 select-none font-sans">
            {/* Decorative Top Wave */}
            <svg className="absolute top-0 left-0 w-full h-24 pointer-events-none" viewBox="0 0 240 96" preserveAspectRatio="none">
                {isHealth ? (
                    <>
                        <path d="M150,0 C190,15 215,35 240,58 L240,0 Z" fill={blue} />
                        <path d="M168,0 C198,10 220,24 240,42 L240,0 Z" fill="#5BB43A" />
                    </>
                ) : (
                    <>
                        <path d="M0,0 L240,0 L240,22 C170,6 90,10 0,48 Z" fill={navy} />
                        <path d="M0,0 L120,0 C65,12 28,36 0,72 Z" fill={blue} />
                        <path d="M0,0 L80,0 C40,10 18,30 0,58 Z" fill="#00AEEF" opacity="0.7" />
                    </>
                )}
            </svg>

            {/* Logo */}
            <div className="relative z-10 pt-6 px-3">
                <VistaranBrandLogo customLogoUrl={customLogoUrl} />
            </div>

            {/* Photo */}
            <div className="relative z-10 flex flex-col items-center mt-1">
                <div
                    className={`w-[96px] h-[96px] ${isHealth ? 'rounded-md' : 'rounded-full'} overflow-hidden border-[3px] shadow-md bg-slate-100`}
                    style={{ borderColor: isHealth ? navy : blue }}
                >
                    <img src={avatarUrl} alt={user.name} className="w-full h-full object-cover" />
                </div>

                {/* Pill Name Banner */}
                <div
                    className="mt-2.5 px-4 py-1.5 rounded-full text-white text-center shadow-md w-[202px]"
                    style={{ backgroundColor: navy }}
                >
                    <p className="text-[13px] font-black leading-tight truncate">{user.name}</p>
                    {!isHealth && (
                        <p className="text-[8.5px] font-semibold text-sky-200 truncate">{user.designation || user.role}</p>
                    )}
                </div>
                {isHealth && (
                    <p className="text-[10px] font-bold text-slate-800 mt-1 text-center truncate w-[200px]">
                        {user.designation || user.role}
                    </p>
                )}
            </div>

            {/* Icon Info Rows */}
            <div className="relative z-10 px-4 text-[9.5px] space-y-1 text-slate-800">
                <div className="flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[7px] shrink-0" style={{ backgroundColor: navy }}>
                        <i className="fas fa-user" />
                    </span>
                    <span className="w-[62px] font-bold">Employee ID</span>
                    <span className="font-semibold truncate">: {empId}</span>
                </div>
                <div className="flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[7px] shrink-0" style={{ backgroundColor: navy }}>
                        <i className="fas fa-briefcase" />
                    </span>
                    <span className="w-[62px] font-bold">Job ID</span>
                    <span className="font-semibold truncate">: {jobId}</span>
                </div>
                <div className="flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[7px] shrink-0" style={{ backgroundColor: navy }}>
                        <i className="fas fa-building" />
                    </span>
                    <span className="w-[62px] font-bold">Department</span>
                    <span className="font-semibold truncate">: {user.department || 'Staff'}</span>
                </div>
            </div>

            {/* Footer with QR + Wave */}
            <div className="relative h-[68px] w-full flex items-end justify-between px-4 pb-2">
                {showQRCode ? (
                    <div className="z-10 bg-white p-0.5 rounded shadow border border-slate-200 mb-1">
                        {renderQR(qrData, 42, '#0f172a')}
                    </div>
                ) : (
                    <div />
                )}
                <svg className="absolute bottom-0 left-0 w-full h-[58px] pointer-events-none" viewBox="0 0 240 58" preserveAspectRatio="none">
                    <path d="M0,58 C65,45 120,12 240,18 L240,58 Z" fill={navy} />
                    <path d="M0,58 C80,38 145,4 240,8 L240,18 C145,14 75,46 0,58 Z" fill={green} />
                </svg>
                <div className="z-10 text-right text-white text-[9px] font-bold italic leading-tight max-w-[125px] pb-1">
                    {isHealth ? 'Work Smart\nCare Better' : tagline}
                </div>
            </div>
        </div>
    );
};

export const VhcsBackCard: React.FC<VhcsCardProps> = ({
    variant,
    user,
    empId,
    primaryColor,
    darkColor,
    companyName = 'Vistaran Health Care Services Pvt Ltd.',
    customLogoUrl,
    showQRCode = true,
    showBarcode = true,
    renderQR,
    renderBarcode,
}) => {
    const jobId = `JOB-${(user.id || '001').replace(/\D/g, '').slice(-3).padStart(3, '0') || '101'}`;
    const qrData = `ID:${empId}|NAME:${user.name}|DEPT:${user.department}|ROLE:${user.role}`;
    const navy = darkColor || '#0B2D5C';
    const blue = primaryColor || '#0077C8';
    const isRibbon = variant === 'vhcs-ribbon';

    return (
        <div className="w-[240px] h-[380px] rounded-[16px] overflow-hidden shadow-2xl bg-white relative flex flex-col justify-between border border-slate-200 select-none font-sans">
            <div className="pt-5 px-4">
                <VistaranBrandLogo customLogoUrl={customLogoUrl} compact />
            </div>

            <div className="px-4 flex-1 flex flex-col justify-center gap-3 z-10">
                {isRibbon ? (
                    <>
                        <div className="rounded-lg overflow-hidden border" style={{ borderColor: navy }}>
                            <div className="py-1.5 text-center text-white text-[11px] font-black tracking-wide" style={{ backgroundColor: navy }}>
                                Employee Guidelines
                            </div>
                            <div className="p-3 space-y-2.5 text-[9.5px] font-semibold text-slate-700 leading-snug">
                                <div className="flex items-start gap-2">
                                    <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[8px] shrink-0 mt-0.5" style={{ backgroundColor: blue }}>
                                        <i className="fas fa-check" />
                                    </span>
                                    <span>This ID is non-transferable and valid only for company use.</span>
                                </div>
                                <div className="flex items-start gap-2">
                                    <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[8px] shrink-0 mt-0.5" style={{ backgroundColor: blue }}>
                                        <i className="fas fa-check" />
                                    </span>
                                    <span>Keep this ID secure at all times.</span>
                                </div>
                                <div className="flex items-start gap-2">
                                    <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[8px] shrink-0 mt-0.5" style={{ backgroundColor: blue }}>
                                        <i className="fas fa-check" />
                                    </span>
                                    <span>Report loss or damage immediately to HR / Admin.</span>
                                </div>
                            </div>
                        </div>
                        {showQRCode && (
                            <div className="flex justify-center pt-1">
                                <div className="p-1 bg-white rounded-md border border-slate-200 shadow-sm">
                                    {renderQR(qrData, 62, '#0f172a')}
                                </div>
                            </div>
                        )}
                    </>
                ) : (
                    <>
                        {/* Employee Details Box */}
                        <div className="rounded-lg overflow-hidden border bg-white" style={{ borderColor: navy }}>
                            <div className="py-1.5 text-center text-white text-[11px] font-black tracking-wide" style={{ backgroundColor: navy }}>
                                Employee Details
                            </div>
                            <div className="p-3 space-y-1.5 text-[9.5px] text-slate-800">
                                <div className="flex">
                                    <span className="w-[68px] font-bold">Name</span>
                                    <span className="font-semibold truncate">: {user.name}</span>
                                </div>
                                <div className="flex">
                                    <span className="w-[68px] font-bold">Designation</span>
                                    <span className="font-semibold truncate">: {user.designation || user.role}</span>
                                </div>
                                <div className="flex">
                                    <span className="w-[68px] font-bold">Employee ID</span>
                                    <span className="font-semibold truncate">: {empId}</span>
                                </div>
                                <div className="flex">
                                    <span className="w-[68px] font-bold">Job ID</span>
                                    <span className="font-semibold truncate">: {jobId}</span>
                                </div>
                                <div className="flex">
                                    <span className="w-[68px] font-bold">Department</span>
                                    <span className="font-semibold truncate">: {user.department || 'Staff'}</span>
                                </div>
                            </div>
                        </div>

                        {/* Guidelines Icons */}
                        <div className="space-y-2 text-[9px] font-semibold text-slate-700 leading-snug px-1">
                            <div className="flex items-start gap-2">
                                <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[7.5px] shrink-0 mt-0.5" style={{ backgroundColor: navy }}>
                                    <i className="fas fa-shield-halved" />
                                </span>
                                <span>This ID is non-transferable and valid only for company use.</span>
                            </div>
                            <div className="flex items-start gap-2">
                                <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[7.5px] shrink-0 mt-0.5" style={{ backgroundColor: navy }}>
                                    <i className="fas fa-lock" />
                                </span>
                                <span>Keep this ID secure at all times.</span>
                            </div>
                            <div className="flex items-start gap-2">
                                <span className="w-4 h-4 rounded-full text-white flex items-center justify-center text-[7.5px] shrink-0 mt-0.5" style={{ backgroundColor: navy }}>
                                    <i className="fas fa-info" />
                                </span>
                                <span>Report loss or damage immediately to HR / Admin.</span>
                            </div>
                        </div>

                        {showBarcode && (
                            <div className="flex justify-center pt-1">
                                {renderBarcode(empId, '#0f172a', 1.3, 22)}
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Bottom Wave Footer */}
            <div className="relative h-[50px] w-full flex items-end justify-center pb-2">
                <svg className="absolute bottom-0 left-0 w-full h-[50px] pointer-events-none" viewBox="0 0 240 50" preserveAspectRatio="none">
                    <path d="M0,26 C80,48 160,6 240,18 L240,50 L0,50 Z" fill={navy} />
                    <path d="M0,20 C80,40 160,0 240,12 L240,19 C160,8 80,48 0,26 Z" fill="#00AEEF" />
                </svg>
                <span className="relative z-10 text-white text-[9px] font-bold truncate px-3">
                    {companyName}
                </span>
            </div>
        </div>
    );
};
