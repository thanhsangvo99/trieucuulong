export type MobilePlatform = 'android' | 'ios';

export interface InstallStepGuide {
  stepNumber: number;
  title: string;
  shortLabel: string;
  description: string;
  tip: string;
  imageUrl: string;
  imageAlt: string;
  videoTimestampSec: number;
  timestampLabel: string;
}

export interface InstallPlatformGuide {
  id: MobilePlatform;
  name: string;
  browserLabel: string;
  subtitle: string;
  videoUrl: string;
  posterUrl: string;
  videoDurationLabel: string;
  importantNote: string;
  steps: InstallStepGuide[];
}

export function isInstallGuidePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/cai-dat';
}

export function detectMobilePlatform(userAgent: string): MobilePlatform {
  const ua = (userAgent || '').toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) {
    return 'ios';
  }
  return 'android';
}

export function isSamsungInternetBrowser(userAgent: string): boolean {
  return /samsungbrowser/i.test(userAgent || '');
}

export function buildChromeOpenUrl(currentHref: string): string | null {
  if (!currentHref || typeof currentHref !== 'string') return null;
  try {
    const parsed = new URL(currentHref.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const scheme = parsed.protocol.slice(0, -1);
    const target = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
    const fallback = encodeURIComponent(parsed.toString());
    return `intent://${target}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  } catch {
    return null;
  }
}

export function getStepIndexForVideoTime(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 4) return 0;
  if (seconds < 8) return 1;
  return 2;
}

export const INSTALL_GUIDES: Record<MobilePlatform, InstallPlatformGuide> = {
  android: {
    id: 'android',
    name: 'Android',
    browserLabel: 'Google Chrome / Samsung Internet',
    subtitle: 'Cài trực tiếp biểu tượng Triều Cửu Long lên màn hình chính trong 15 giây, không cần tải qua CH Play.',
    videoUrl: '/media/install-android.mp4',
    posterUrl: '/media/poster-android.jpg',
    videoDurationLabel: '0:12',
    importantNote:
      'Nếu bạn đang mở đường link từ trong Zalo hoặc Facebook, hãy chạm dấu ba chấm góc trên và chọn "Mở bằng trình duyệt Chrome" trước khi thực hiện.',
    steps: [
      {
        stepNumber: 1,
        shortLabel: 'Mở menu (⋮)',
        title: 'Mở menu ba chấm góc trên bên phải Chrome',
        description:
          'Mở trang Triều Cửu Long bằng trình duyệt Google Chrome trên điện thoại Android, sau đó chạm vào biểu tượng ba chấm dọc (⋮) ở góc trên bên phải thanh địa chỉ.',
        tip: 'Trên một số dòng máy, Chrome sẽ hiện sẵn thông báo "Thêm Triều CL vào màn hình chính" ở cạnh dưới màn hình.',
        imageUrl: '/src/assets/images/guide_android_step1_1796821220949.jpg',
        imageAlt: 'Minh họa Bước 1 Android: Chạm vào nút menu ba chấm góc trên bên phải trình duyệt Chrome',
        videoTimestampSec: 0,
        timestampLabel: '0:00',
      },
      {
        stepNumber: 2,
        shortLabel: 'Cài đặt ứng dụng',
        title: 'Chọn "Cài đặt ứng dụng" hoặc "Thêm vào MH chính"',
        description:
          'Trong danh sách tùy chọn vừa xổ xuống, kéo nhẹ xuống và chạm vào mục "Cài đặt ứng dụng" (Install app) hoặc "Thêm vào màn hình chính" (Add to Home screen).',
        tip: 'Nếu thấy mục "Thêm vào màn hình chính", chạm vào rồi chọn tiếp "Cài đặt" để ứng dụng chạy toàn màn hình.',
        imageUrl: '/src/assets/images/guide_android_step2_1796821232275.jpg',
        imageAlt: 'Minh họa Bước 2 Android: Chọn mục Cài đặt ứng dụng trong menu Google Chrome',
        videoTimestampSec: 4.2,
        timestampLabel: '0:04',
      },
      {
        stepNumber: 3,
        shortLabel: 'Xác nhận cài',
        title: 'Nhấn "Cài đặt" để hoàn tất lên màn hình chính',
        description:
          'Một hộp thoại xác nhận xuất hiện kèm biểu tượng sóng nước Triều Cửu Long. Nhấn nút "Cài đặt" (Install) và chờ 2–3 giây để biểu tượng ứng dụng hiện ra trên màn hình chính.',
        tip: 'Từ lần sau, bạn chỉ cần chạm trực tiếp vào biểu tượng Triều CL để xem lịch thủy triều toàn màn hình.',
        imageUrl: '/src/assets/images/guide_android_step3_1796821223720.jpg',
        imageAlt: 'Minh họa Bước 3 Android: Xác nhận nút Cài đặt và mở biểu tượng Triều Cửu Long trên màn hình chính',
        videoTimestampSec: 8.2,
        timestampLabel: '0:08',
      },
    ],
  },
  ios: {
    id: 'ios',
    name: 'iPhone / iPad (iOS)',
    browserLabel: 'Trình duyệt Safari',
    subtitle: 'Thêm Triều Cửu Long vào màn hình chính iPhone / iPad bằng Safari — mở 1 chạm mượt mà như ứng dụng gốc.',
    videoUrl: '/media/install-ios.mp4',
    posterUrl: '/media/poster-ios.jpg',
    videoDurationLabel: '0:12',
    importantNote:
      'Trên iPhone/iPad bắt buộc phải dùng trình duyệt Safari của Apple. Nếu đang mở link trong Zalo hoặc Facebook, hãy chọn "Mở bằng Safari" trước.',
    steps: [
      {
        stepNumber: 1,
        shortLabel: 'Chạm Chia sẻ',
        title: 'Chạm biểu tượng Chia sẻ ở thanh dưới Safari',
        description:
          'Mở trang Triều Cửu Long bằng trình duyệt Safari trên iPhone hoặc iPad. Nhìn xuống thanh công cụ ở chính giữa bên dưới và chạm vào biểu tượng Chia sẻ (hình ô vuông có mũi tên hướng lên).',
        tip: 'Nếu thanh công cụ phía dưới tự ẩn khi bạn cuộn trang, hãy vuốt nhẹ màn hình xuống để thanh hiện lại.',
        imageUrl: '/src/assets/images/guide_ios_step1_1796821238141.jpg',
        imageAlt: 'Minh họa Bước 1 iOS: Chạm nút Chia sẻ (ô vuông mũi tên lên) ở thanh công cụ dưới Safari',
        videoTimestampSec: 0,
        timestampLabel: '0:00',
      },
      {
        stepNumber: 2,
        shortLabel: 'Thêm vào MH chính',
        title: 'Cuộn xuống và chọn "Thêm vào MH chính"',
        description:
          'Trong bảng Chia sẻ vừa trượt lên, vuốt danh sách tùy chọn lên phía trên cho đến khi thấy dòng "Thêm vào MH chính" (Add to Home Screen) có biểu tượng dấu cộng (+) trong ô vuông rồi chạm vào.',
        tip: 'Trên iOS 17–18, mục này nằm ngay phía dưới các nút Sao chép và Thêm vào mục ưa thích.',
        imageUrl: '/src/assets/images/guide_ios_step2_1796821240351.jpg',
        imageAlt: 'Minh họa Bước 2 iOS: Chọn dòng Thêm vào MH chính trong bảng chia sẻ của Safari',
        videoTimestampSec: 4.2,
        timestampLabel: '0:04',
      },
      {
        stepNumber: 3,
        shortLabel: 'Nhấn Thêm',
        title: 'Nhấn "Thêm" (Add) ở góc trên bên phải',
        description:
          'Màn hình xác nhận sẽ hiển thị biểu tượng sóng nước cùng tên rút gọn "Triều CL". Bạn chỉ cần nhấn nút "Thêm" (Add) ở góc trên bên phải để hoàn tất cài đặt lên màn hình chính iPhone.',
        tip: 'Mở ứng dụng từ màn hình chính sẽ ẩn toàn bộ thanh địa chỉ Safari và tự nhớ trạm thủy văn yêu thích của bạn.',
        imageUrl: '/src/assets/images/guide_ios_step3_1796821290527.jpg',
        imageAlt: 'Minh họa Bước 3 iOS: Nhấn nút Thêm ở góc trên bên phải để thêm biểu tượng lên màn hình chính iPhone',
        videoTimestampSec: 8.2,
        timestampLabel: '0:08',
      },
    ],
  },
};
