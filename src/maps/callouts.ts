import { Vec3 } from '../core/types';

export interface MinimapLabel {
  text: string;
  x: number;
  z: number;
  color?: string;
}

export function getZoneCallout(mapId: string, pos: Vec3): string {
  if (mapId === 'dust') {
    const x = pos.x / 1.4;
    const z = pos.z / 1.4;
    if (z > 20) return 'Т-Спавн';
    if (z < -22 && Math.abs(x) < 10) return 'КТ-Спавн';
    if (x > 12 && z < -15) return 'Плент А';
    if (x > 14 && z >= -15 && z < 12) return 'Лонг А';
    if (x > 10 && z >= 12 && z <= 21) return 'Двери Лонга';
    if (x >= 3 && x <= 13 && z >= -16 && z < 2) return 'Шорт';
    if (x < -12 && z < -8) return 'Плент Б';
    if (x < -12 && z >= -8 && z <= 16) return 'Тёмка (Тоннель Б)';
    if (Math.abs(x) <= 6 && z <= -10 && z >= -22) return 'Двери Мида';
    return 'Мид';
  }

  if (mapId === 'polygon') {
    const x = pos.x / 1.4;
    const z = pos.z / 1.4;
    if (z < -16) return 'База КТ';
    if (z > 16) return 'База Т';
    if (z >= -16 && z < -8 && Math.abs(x) < 10) return 'Балкон КТ';
    if (z <= 16 && z > 8 && Math.abs(x) < 10) return 'Балкон Т';
    if (x < -11) return 'Контейнеры';
    if (x > 11) return 'Киллхаус';
    return 'Центр (Мост)';
  }

  if (mapId === 'terminal') {
    const x = pos.x / 1.4;
    const z = pos.z / 1.4;
    if (pos.y > 1.8 && Math.abs(x) < 10 && Math.abs(z) < 10) {
      return 'Центр (2 этаж)';
    }
    if (
      (Math.abs(x) < 6 && Math.abs(z) >= 8 && Math.abs(z) <= 15) ||
      (Math.abs(z) < 6 && Math.abs(x) >= 8 && Math.abs(x) <= 15)
    ) {
      return 'Рампа';
    }
    if (x <= 0 && z <= 0) return 'Контейнеры СЗ';
    if (x > 0 && z <= 0) return 'Контейнеры СВ';
    if (x <= 0 && z > 0) return 'Контейнеры ЮЗ';
    return 'Контейнеры ЮВ';
  }

  if (mapId === 'outpost') {
    if (Math.abs(pos.x) <= 7.5 && Math.abs(pos.z) <= 7.5) {
      return pos.y > 2.6 ? 'Крыша бункера' : 'Бункер';
    }
    if (pos.x < -14 && pos.z < -10) return 'Вышка';
    if (pos.x > 13 && pos.z < -4) return 'Склад';
    if (pos.x > 8 && pos.z > 12) return 'Вертолётная зона';
    if (pos.z > 12) return 'Блокпост';
    return 'Периметр';
  }

  return '';
}

export function getMapLabels(mapId: string): MinimapLabel[] {
  if (mapId === 'dust') {
    return [
      { text: 'A', x: 17.5 * 1.4, z: -24 * 1.4, color: '#fbbf24' },
      { text: 'B', x: -17.5 * 1.4, z: -14.5 * 1.4, color: '#38bdf8' },
      { text: 'MID', x: 0, z: 0, color: '#cbd5e1' },
      { text: 'LONG', x: 20 * 1.4, z: 0, color: '#cbd5e1' },
    ];
  }
  if (mapId === 'polygon') {
    return [
      { text: 'КТ', x: 0, z: -21 * 1.4, color: '#60a5fa' },
      { text: 'Т', x: 0, z: 21 * 1.4, color: '#f87171' },
      { text: 'MID', x: 0, z: 0, color: '#cbd5e1' },
    ];
  }
  if (mapId === 'terminal') {
    return [
      { text: '2 ЭТ', x: 0, z: 0, color: '#fbbf24' },
      { text: 'СЗ', x: -14 * 1.4, z: -14 * 1.4, color: '#cbd5e1' },
      { text: 'СВ', x: 14 * 1.4, z: -14 * 1.4, color: '#cbd5e1' },
      { text: 'ЮЗ', x: -14 * 1.4, z: 14 * 1.4, color: '#cbd5e1' },
      { text: 'ЮВ', x: 14 * 1.4, z: 14 * 1.4, color: '#cbd5e1' },
    ];
  }
  if (mapId === 'outpost') {
    return [
      { text: 'БУНКЕР', x: 0, z: 0, color: '#38bdf8' },
      { text: 'ВЫШКА', x: -21, z: -21, color: '#cbd5e1' },
      { text: 'СКЛАД', x: 22, z: -13, color: '#cbd5e1' },
      { text: 'H', x: 19, z: 21, color: '#fbbf24' },
    ];
  }
  return [];
}
