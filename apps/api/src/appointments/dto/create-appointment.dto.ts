export class CreateAppointmentDto {
  client!: {
    /** Cliente elegido de la lista. */
    id?: number;
    /** La oficina ha dicho que es otro cliente aunque el teléfono ya esté en una ficha. */
    newClient?: boolean;
    name: string;
    phone: string;
    email?: string;
    type?: string;
  };
  vehicle?: {
    plate?: string;
    vin?: string;
    model?: string;
    notes?: string;
  };
  technicianId!: string;
  startAt!: string;
  endAt?: string;
  durationMinutes?: number;
  workType!: string;
  notes?: string;
}
