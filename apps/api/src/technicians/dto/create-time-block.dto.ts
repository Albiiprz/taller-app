export class CreateTimeBlockDto {
  type!: 'VACATION' | 'INTERNAL' | 'MEDICAL' | 'SICK_LEAVE' | 'TRAINING';
  startAt!: string;
  endAt!: string;
  note?: string;
}
