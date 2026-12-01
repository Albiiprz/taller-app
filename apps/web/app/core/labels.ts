/** Tipos de ausencia que se pueden apuntar en «Bloqueos». */
export const ABSENCE_KINDS = ["VACATION", "MEDICAL", "SICK_LEAVE", "TRAINING", "INTERNAL"] as const;
export type AbsenceKind = (typeof ABSENCE_KINDS)[number];
export type TimeBlockKind = "APPOINTMENT" | AbsenceKind;

const ABSENCE_LABEL: Record<AbsenceKind, string> = {
  VACATION: "Vacaciones",
  MEDICAL: "Médico",
  SICK_LEAVE: "Baja médica",
  TRAINING: "Formación",
  INTERNAL: "Bloqueo interno",
};

export function timeBlockLabel(kind: TimeBlockKind): string {
  return kind === "APPOINTMENT" ? "Cita" : ABSENCE_LABEL[kind] ?? "Bloqueo";
}

export function timeBlockFormLabel(kind: AbsenceKind): string {
  return ABSENCE_LABEL[kind];
}
