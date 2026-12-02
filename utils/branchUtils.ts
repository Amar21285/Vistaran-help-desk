import { InventoryItem } from '../types';

export interface BranchOption {
    key: string;
    label: string;
    count: number;
    rawLocations: string[];
}

/**
 * Returns the trimmed location string for an inventory item, falling back to assignedToLocation or 'Unassigned'.
 */
export const getItemBranchLocation = (item: Pick<InventoryItem, 'location' | 'assignedToLocation'>): string => {
    const loc = (item.location || item.assignedToLocation || '').replace(/\s+/g, ' ').trim();
    return loc || 'Unassigned';
};

/**
 * Derives a canonical grouping key and clean base name from a raw branch/location string.
 * Groups minor spelling/spacing variants that share the same branch code (e.g. "Bhandup-001", "BHANDUOP -001").
 */
export const parseBranchLocation = (rawLocation: string): { key: string; baseName: string; code?: string } => {
    const clean = (rawLocation || '').replace(/\s+/g, ' ').trim() || 'Unassigned';
    const codeMatch = clean.match(/(?:[-\s]|branch)0*(\d{2,3})$/i);

    if (codeMatch) {
        const paddedCode = codeMatch[1].padStart(3, '0');
        const strippedBase = clean
            .slice(0, codeMatch.index)
            .replace(/[\s-]+$/g, '')
            .replace(/\bbranch\b/gi, '')
            .replace(/\s+/g, ' ')
            .trim();
        return {
            key: `code:${paddedCode}`,
            baseName: strippedBase || `Branch ${paddedCode}`,
            code: paddedCode,
        };
    }

    return {
        key: `name:${clean.toLowerCase()}`,
        baseName: clean,
    };
};

/**
 * Builds a sorted list of branch filter options from inventory items.
 */
export const getBranchOptions = (inventory: InventoryItem[]): BranchOption[] => {
    const groups = new Map<string, {
        code?: string;
        count: number;
        rawSet: Set<string>;
        nameScores: Map<string, number>;
    }>();

    inventory.forEach(item => {
        const rawLoc = getItemBranchLocation(item);
        const { key, baseName, code } = parseBranchLocation(rawLoc);

        let group = groups.get(key);
        if (!group) {
            group = { code, count: 0, rawSet: new Set<string>(), nameScores: new Map<string, number>() };
            groups.set(key, group);
        }

        group.count += 1;
        group.rawSet.add(rawLoc);
        // Prefer mixed-case labels over ALL-CAPS when frequencies tie
        const isAllUpper = baseName === baseName.toUpperCase() && /[A-Z]/.test(baseName);
        const weight = isAllUpper ? 0.9 : 1;
        group.nameScores.set(baseName, (group.nameScores.get(baseName) || 0) + weight);
    });

    const options: BranchOption[] = [];
    groups.forEach((group, key) => {
        let bestName = '';
        let bestScore = -1;
        group.nameScores.forEach((score, name) => {
            if (score > bestScore) {
                bestScore = score;
                bestName = name;
            }
        });

        const label = group.code ? `Branch ${group.code} - ${bestName}` : bestName;
        options.push({
            key,
            label,
            count: group.count,
            rawLocations: Array.from(group.rawSet).sort(),
        });
    });

    return options.sort((a, b) => {
        const aIsCode = a.key.startsWith('code:');
        const bIsCode = b.key.startsWith('code:');
        if (aIsCode && bIsCode) return a.key.localeCompare(b.key);
        if (aIsCode) return -1;
        if (bIsCode) return 1;
        return a.label.localeCompare(b.label);
    });
};

/**
 * Checks whether an inventory item belongs to the selected branch filter key.
 */
export const matchesBranchFilter = (item: InventoryItem, branchKey: string): boolean => {
    if (!branchKey || branchKey === 'all') return true;
    const { key } = parseBranchLocation(getItemBranchLocation(item));
    return key === branchKey;
};

/**
 * Sanitizes a branch label for safe inclusion in downloaded report filenames.
 */
export const sanitizeFilenamePart = (value: string): string => {
    return value.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Branch';
};
