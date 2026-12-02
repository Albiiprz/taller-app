export class UpdateAppointmentDto {
  client?: {
    /** Cliente elegido de la lista: la cita pasa a él, sin tocar la ficha del anterior. */
    id?: number;
    name?: string;
    phone?: string;
    email?: string;
    type?: string;
  };
  vehicle?: {
    plate?: string;
    vin?: string;
    model?: string;
    notes?: string;
  };
  technicianId?: string;
  startAt?: string;
  endAt?: string;
  durationMinutes?: number;
  workType?: string;
  notes?: string;
}
