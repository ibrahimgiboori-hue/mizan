import { Language, PartnerProfile, PartnerRole, ProjectState } from '../types';

/**
 * Returns ONLY partners actively linked to THIS project (assigned in BOQ/materials,
 * present in deliveries/equipment rentals/progress/payments, or explicitly added to this project).
 * Keeps brand-new empty projects clean in Accounts & Workflow Guidance!
 */
export function getProjectPartnerNames(state: ProjectState, role: PartnerRole): string[] {
  const set = new Set<string>();

  if (role === 'subcontractor') {
    (state.projectPartnerNames?.subcontractors ?? []).forEach((n) => {
      if (n.trim()) set.add(n.trim());
    });
    state.boqItems.forEach((b) => {
      if (b.laborSubcontractorName.trim()) set.add(b.laborSubcontractorName.trim());
      b.laborSplits?.forEach((sp) => {
        if (sp.subcontractorName.trim()) set.add(sp.subcontractorName.trim());
      });
    });
    state.progressMeasurements.forEach((p) => {
      if (p.subcontractorName.trim()) set.add(p.subcontractorName.trim());
    });
    (state.subcontractorPayments ?? []).forEach((sp) => {
      if (sp.subcontractorName.trim()) set.add(sp.subcontractorName.trim());
    });
  } else {
    (state.projectPartnerNames?.suppliers ?? []).forEach((n) => {
      if (n.trim()) set.add(n.trim());
    });
    state.boqItems.forEach((b) => {
      if (
        b.primarySupplierName.trim() &&
        b.scopeType !== 'Labor Only' &&
        !b.primarySupplierName.startsWith('N/A')
      ) {
        set.add(b.primarySupplierName.trim());
      }
    });
    state.materialRecipes.forEach((m) => {
      if (m.assignedSupplierName?.trim()) set.add(m.assignedSupplierName.trim());
    });
    state.supplyDeliveries.forEach((d) => {
      if (d.supplierName.trim()) set.add(d.supplierName.trim());
    });
    (state.equipmentRentals ?? []).forEach((r) => {
      if (r.lessorName.trim()) set.add(r.lessorName.trim());
    });
  }

  return Array.from(set);
}

/**
 * Returns all known partners across the shared company directory + this project
 * (used for autocomplete picklists when assigning a partner).
 */
export function getKnownPartnerNames(state: ProjectState, role: PartnerRole): string[] {
  const set = new Set<string>(getProjectPartnerNames(state, role));

  (state.partners ?? [])
    .filter((p) => p.role === role && p.name.trim() !== '')
    .forEach((p) => set.add(p.name.trim()));

  return Array.from(set);
}

export function findPartnerProfile(
  state: ProjectState,
  role: PartnerRole,
  name: string
): PartnerProfile | undefined {
  const trimmed = name.trim();
  if (!trimmed) return undefined;
  return (state.partners ?? []).find(
    (p) => p.role === role && p.name.trim() === trimmed
  );
}

export function formatPartnerSummary(
  profile: PartnerProfile | undefined,
  lang: Language
): string {
  if (!profile) return '';
  const parts: string[] = [];
  if (profile.entityType === 'individual') {
    parts.push(lang === 'ar' ? 'فرد' : 'Individual');
    if (profile.nationalId) {
      parts.push(`${lang === 'ar' ? 'هوية' : 'ID'}: ${profile.nationalId}`);
    }
    if (profile.mobile) {
      parts.push(`${lang === 'ar' ? 'جوال' : 'Mobile'}: ${profile.mobile}`);
    }
  } else {
    parts.push(lang === 'ar' ? 'منشأة' : 'Company');
    if (profile.crNumber) {
      parts.push(`${lang === 'ar' ? 'س.ت' : 'CR'}: ${profile.crNumber}`);
    }
    if (profile.contactPersonName) {
      parts.push(
        `${lang === 'ar' ? 'مسؤول الاتصال' : 'Contact'}: ${profile.contactPersonName}`
      );
    }
    if (profile.contactPersonPhone) {
      parts.push(profile.contactPersonPhone);
    }
  }
  return parts.join(' · ');
}

export function upsertPartnerList(
  existing: PartnerProfile[] | undefined,
  partner: PartnerProfile
): PartnerProfile[] {
  const list = existing ?? [];
  const trimmedName = partner.name.trim();
  if (!trimmedName) return list;

  const clean: PartnerProfile = {
    ...partner,
    name: trimmedName,
    nationalId: partner.nationalId?.trim() || undefined,
    mobile: partner.mobile?.trim() || undefined,
    crNumber: partner.crNumber?.trim() || undefined,
    contactPersonName: partner.contactPersonName?.trim() || undefined,
    contactPersonPhone: partner.contactPersonPhone?.trim() || undefined,
  };

  const idx = list.findIndex(
    (p) => p.id === clean.id || (p.role === clean.role && p.name.trim() === trimmedName)
  );
  if (idx >= 0) {
    return list.map((p, i) => (i === idx ? { ...p, ...clean, id: p.id } : p));
  }
  return [...list, clean];
}
