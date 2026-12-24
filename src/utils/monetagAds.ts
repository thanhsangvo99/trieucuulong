export type MonetagSlotKey = 'inpage-push' | 'vignette' | 'push-notifications';

export interface MonetagSlotSpec {
  key: MonetagSlotKey;
  zone: string;
  src: string;
  label: string;
  description: string;
  usesCfAsync?: boolean;
}

export const MONETAG_SLOTS: Record<MonetagSlotKey, MonetagSlotSpec> = {
  'inpage-push': {
    key: 'inpage-push',
    zone: '12517131',
    src: 'https://nap5k.com/tag.min.js',
    label: 'Monetag In-Page Push (Thông báo góc màn hình)',
    description:
      'Hiển thị banner thông báo nhỏ gọn ngay trên trang chính, không che biểu đồ thủy triều.',
  },
  vignette: {
    key: 'vignette',
    zone: '12517132',
    src: 'https://n6wxm.com/vignette.min.js',
    label: 'Monetag Vignette Banner (Banner toàn màn hình)',
    description:
      'Hiển thị banner toàn màn hình có nút đóng rõ ràng, tối ưu doanh thu trên điện thoại.',
  },
  'push-notifications': {
    key: 'push-notifications',
    zone: '12516975',
    src: 'https://5gvci.com/act/files/tag.min.js?z=12516975',
    label: 'Monetag Push Notifications (Thông báo đẩy)',
    description:
      'Xin phép thông báo đẩy kèm file sw.js tích hợp chung an toàn với PWA, tạo doanh thu dài hạn kể cả khi đóng trang.',
    usesCfAsync: true,
  },
};

export interface MonetagToggleState {
  monetagInPagePushEnabled: boolean;
  monetagVignetteEnabled: boolean;
  monetagPushNotificationsEnabled: boolean;
}

export function getActiveMonetagSlots(state: MonetagToggleState): MonetagSlotSpec[] {
  const active: MonetagSlotSpec[] = [];
  if (state.monetagInPagePushEnabled) {
    active.push(MONETAG_SLOTS['inpage-push']);
  }
  if (state.monetagVignetteEnabled) {
    active.push(MONETAG_SLOTS.vignette);
  }
  if (state.monetagPushNotificationsEnabled) {
    active.push(MONETAG_SLOTS['push-notifications']);
  }
  return active;
}
