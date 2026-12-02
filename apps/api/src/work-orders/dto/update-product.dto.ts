export class UpdateProductDto {
  name?: string;
  description?: string;
  minStock?: number;
  unit?: string;
  location?: string;
  barcode?: string;
  price?: number | string | null;
  kind?: string;
  /** Servicio: minutos de mano de obra puestos a mano (null = la media de las órdenes). */
  laborMinutes?: number | null;
}
