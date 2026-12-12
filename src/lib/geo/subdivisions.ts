/**
 * Selectable states/provinces per country + postal-code validation rules.
 * Shared by checkout, merchant delivery zones and business verification.
 * Values are subdivision NAMES so they match merchant delivery-zone names.
 */

export const SUBDIVISIONS: Record<string, string[]> = {
  US: [
    'Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut','Delaware',
    'Florida','Georgia','Hawaii','Idaho','Illinois','Indiana','Iowa','Kansas','Kentucky','Louisiana',
    'Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri','Montana',
    'Nebraska','Nevada','New Hampshire','New Jersey','New Mexico','New York','North Carolina',
    'North Dakota','Ohio','Oklahoma','Oregon','Pennsylvania','Rhode Island','South Carolina',
    'South Dakota','Tennessee','Texas','Utah','Vermont','Virginia','Washington','West Virginia',
    'Wisconsin','Wyoming','District of Columbia',
  ],
  NG: [
    'Abia','Adamawa','Akwa Ibom','Anambra','Bauchi','Bayelsa','Benue','Borno','Cross River','Delta',
    'Ebonyi','Edo','Ekiti','Enugu','Gombe','Imo','Jigawa','Kaduna','Kano','Katsina','Kebbi','Kogi',
    'Kwara','Lagos','Nasarawa','Niger','Ogun','Ondo','Osun','Oyo','Plateau','Rivers','Sokoto',
    'Taraba','Yobe','Zamfara','Federal Capital Territory',
  ],
  CA: [
    'Alberta','British Columbia','Manitoba','New Brunswick','Newfoundland and Labrador',
    'Northwest Territories','Nova Scotia','Nunavut','Ontario','Prince Edward Island','Quebec',
    'Saskatchewan','Yukon',
  ],
  MX: [
    'Aguascalientes','Baja California','Baja California Sur','Campeche','Chiapas','Chihuahua',
    'Ciudad de México','Coahuila','Colima','Durango','Guanajuato','Guerrero','Hidalgo','Jalisco',
    'México','Michoacán','Morelos','Nayarit','Nuevo León','Oaxaca','Puebla','Querétaro',
    'Quintana Roo','San Luis Potosí','Sinaloa','Sonora','Tabasco','Tamaulipas','Tlaxcala',
    'Veracruz','Yucatán','Zacatecas',
  ],
  GB: ['England','Scotland','Wales','Northern Ireland'],
  GH: ['Ashanti','Central','Eastern','Greater Accra','Northern','Upper East','Upper West','Volta','Western','Bono','Ahafo','North East','Savannah','Oti','Western North','Upper West'],
  KE: ['Nairobi','Mombasa','Kisumu','Nakuru','Uasin Gishu','Kiambu','Machakos','Kajiado','Murang’a','Nyeri','Kilifi','Kakamega','Bungoma','Meru','Embu','Garissa','Narok','Kericho','Bomet','Trans Nzoia'],
  ZA: ['Eastern Cape','Free State','Gauteng','KwaZulu-Natal','Limpopo','Mpumalanga','Northern Cape','North West','Western Cape'],
  EG: ['Cairo','Giza','Alexandria','Dakahlia','Red Sea','Beheira','Fayoum','Gharbia','Ismailia','Monufia','Minya','Qalyubia','New Valley','Suez','Aswan','Assiut','Beni Suef','Port Said','Damietta','Sharqia','South Sinai','Kafr El Sheikh','Matrouh','Luxor','Qena','North Sinai','Sohag'],
  MA: ['Casablanca-Settat','Rabat-Salé-Kénitra','Marrakesh-Safi','Fès-Meknès','Tanger-Tétouan-Al Hoceïma','Oriental','Béni Mellal-Khénifra','Drâa-Tafilalet','Souss-Massa','Guelmim-Oued Noun','Laâyoune-Sakia El Hamra','Dakhla-Oued Ed-Dahab'],
};

export function getSubdivisions(countryCode: string | null | undefined): string[] {
  const code = String(countryCode || '').toUpperCase();
  return SUBDIVISIONS[code] || [];
}

export type PostalInfo = {
  pattern: RegExp | null;
  placeholder: string;
  required: boolean;
  example: string;
};

const POSTAL: Record<string, PostalInfo> = {
  US: { pattern: /^\d{5}(-\d{4})?$/, placeholder: 'ZIP code (12345 or 12345-6789)', required: true, example: '12345 or 12345-6789' },
  CA: { pattern: /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/, placeholder: 'Postal code (A1A 1A1)', required: true, example: 'A1A 1A1' },
  MX: { pattern: /^\d{5}$/, placeholder: 'Postal code (5 digits)', required: true, example: '06600' },
  NG: { pattern: /^\d{6}$/, placeholder: 'Postal code (6 digits)', required: true, example: '100001' },
  GB: { pattern: /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s*\d[A-Za-z]{2}$/, placeholder: 'Postcode (SW1A 1AA)', required: true, example: 'SW1A 1AA' },
  KE: { pattern: /^\d{5}$/, placeholder: 'Postal code (5 digits)', required: true, example: '00100' },
  ZA: { pattern: /^\d{4}$/, placeholder: 'Postal code (4 digits)', required: true, example: '0001' },
  EG: { pattern: /^\d{5}$/, placeholder: 'Postal code (5 digits)', required: true, example: '11511' },
  MA: { pattern: /^\d{5}$/, placeholder: 'Postal code (5 digits)', required: true, example: '10000' },
};

export function getPostalInfo(countryCode: string | null | undefined): PostalInfo {
  const code = String(countryCode || '').toUpperCase();
  return POSTAL[code] || { pattern: null, placeholder: 'Postal / ZIP code (if applicable)', required: false, example: '' };
}

export function isPostalValid(countryCode: string | null | undefined, value: string): boolean {
  const info = getPostalInfo(countryCode);
  const trimmed = String(value || '').trim();
  if (!info.required) return true;
  if (!info.pattern) return trimmed.length > 0;
  return info.pattern.test(trimmed);
}