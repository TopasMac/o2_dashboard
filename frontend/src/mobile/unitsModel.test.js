import { buildWhatsappText, getSafeUrl, normalizeUnit } from './unitsModel';

const row = {
  id: 1,
  unit_name: 'ExampleCondo_022',
  city: 'Playa del Carmen',
  status: 'Active',
  unit_number: '22',
  unit_floor: '3',
  access_type: 'Lockbox',
  access_code: '0042',
  wifi_name: 'Example-Test-WiFi',
  wifi_password: 'fictional-test-password',
  condo_name: 'Example Condo',
  condo_door_code: '0519#',
  condo_google_maps: 'https://example.com/test-map',
};

describe('units model', () => {
  test('builds the structured WhatsApp message', () => {
    expect(buildWhatsappText(normalizeUnit(row))).toBe([
      '*Condo:* Example Condo',
      '📍 https://example.com/test-map',
      '',
      '*Departamento:* 22',
      '*Piso:* 3',
      '*Acceso:* Lockbox',
      '*Codigo:* 0042',
      '*Codigo Edificio:* 0519#',
      '',
      '*Wifi:* Example-Test-WiFi',
      '*Password:* fictional-test-password',
    ].join('\n'));
  });

  test('formats all English labels and preserves code characters', () => {
    expect(buildWhatsappText(normalizeUnit(row), 'en')).toBe([
      '*Condo:* Example Condo', '📍 https://example.com/test-map', '',
      '*Apartment:* 22', '*Floor:* 3', '*Access:* Lockbox', '*Code:* 0042', '*Building code:* 0519#', '',
      '*Wi-Fi:* Example-Test-WiFi', '*Password:* fictional-test-password',
    ].join('\n'));
  });

  test('omits empty fields and groups', () => {
    const text = buildWhatsappText(normalizeUnit({
      ...row,
      condo_door_code: ' ',
      condo_google_maps: null,
      wifi_name: '',
      wifi_password: null,
    }));

    expect(text).toBe([
      '*Condo:* Example Condo',
      '',
      '*Departamento:* 22',
      '*Piso:* 3',
      '*Acceso:* Lockbox',
      '*Codigo:* 0042',
    ].join('\n'));
    expect(text).not.toMatch(/Mapa|Edificio|Wifi|Password/);
  });

  test('only accepts http(s) map links', () => {
    expect(getSafeUrl('javascript:alert(1)')).toBe('');
    expect(getSafeUrl('not a url')).toBe('');
    expect(getSafeUrl('https://example.com/test-map')).toBe('https://example.com/test-map');
  });
});
