import { describe, expect, it } from 'vitest';
import { nextItemNumber, parsePastedBoq } from '../components/BoqQuickAdd';

describe('BOQ quick add', () => {
  it('continues the numbering pattern of the last item', () => {
    expect(nextItemNumber([], 'ARK')).toBe('ARK-01');
    expect(nextItemNumber([{ itemCode: '1.4' }], 'ARK')).toBe('1.5');
    expect(nextItemNumber([{ itemCode: 'B-09' }], 'ARK')).toBe('B-10');
    expect(nextItemNumber([{ itemCode: '3' }, { itemCode: '4' }], 'ARK')).toBe('5');
  });

  it('reads rows pasted from Excel, skipping headings and an extra total column', () => {
    const rows = parsePastedBoq(
      [
        '4\tتوريد وتركيب بلاط أرضيات بورسلين\tم2\t600\t172.5\t103500',
        '\tأعمال الدهانات\t\t\t',
        '7\tأبواب خشب\tعدد\t18\t1,725.00\t31,050.00',
        '\tتمديدات كهرباء\tنقطة\t٢٤٠\t115',
      ].join('\n')
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ code: '4', desc: 'توريد وتركيب بلاط أرضيات بورسلين', unit: 'م2', qty: 600, rate: 172.5 });
    expect(rows[1]).toMatchObject({ code: '7', unit: 'عدد', qty: 18, rate: 1725 });
    expect(rows[2]).toMatchObject({ code: '', desc: 'تمديدات كهرباء', unit: 'نقطة', qty: 240, rate: 115 });
  });
});
