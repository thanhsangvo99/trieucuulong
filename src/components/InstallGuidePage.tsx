import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  Maximize2,
  Play,
  RotateCcw,
  Smartphone,
  X,
} from 'lucide-react';
import {
  buildChromeOpenUrl,
  getStepIndexForVideoTime,
  INSTALL_GUIDES,
  type InstallStepGuide,
  type MobilePlatform,
} from '../utils/installGuide';

interface InstallGuidePageProps {
  onBackToMain: () => void;
  detectedPlatform: MobilePlatform;
  isInstallable: boolean;
  isInstalled: boolean;
  isSamsungBrowser?: boolean;
  onTriggerNativeInstall: () => Promise<boolean>;
}

export const InstallGuidePage: React.FC<InstallGuidePageProps> = ({
  onBackToMain,
  detectedPlatform,
  isInstallable,
  isInstalled,
  isSamsungBrowser = false,
  onTriggerNativeInstall,
}) => {
  const [selectedPlatform, setSelectedPlatform] = useState<MobilePlatform>(detectedPlatform);
  const [activeVideoStep, setActiveVideoStep] = useState<number>(0);
  const [installingNative, setInstallingNative] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);
  const [zoomedStep, setZoomedStep] = useState<InstallStepGuide | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [iconFailed, setIconFailed] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const guide = INSTALL_GUIDES[selectedPlatform];
  const chromeIntentUrl =
    typeof window !== 'undefined' ? buildChromeOpenUrl(window.location.href) : null;
  const showSamsungNotice = isSamsungBrowser && selectedPlatform === 'android' && !isInstalled;

  useEffect(() => {
    setSelectedPlatform(detectedPlatform);
  }, [detectedPlatform]);

  useEffect(() => {
    setActiveVideoStep(0);
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
      videoRef.current.load();
    }
  }, [selectedPlatform]);

  useEffect(() => {
    if (!zoomedStep) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setZoomedStep(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomedStep]);

  const handleSeekToStep = (step: InstallStepGuide) => {
    const video = videoRef.current;
    setActiveVideoStep(step.stepNumber - 1);
    if (!video) return;
    try {
      video.currentTime = step.videoTimestampSec;
      void video.play().catch(() => {
        // Ignore autoplay restrictions if user has not interacted with media element yet
      });
    } catch {
      // ignore media seek errors before metadata finishes loading
    }
  };

  const handleReplayVideo = () => {
    const video = videoRef.current;
    setActiveVideoStep(0);
    if (!video) return;
    try {
      video.currentTime = 0;
      void video.play().catch(() => {
        // ignore
      });
    } catch {
      // ignore
    }
  };

  const handleNativeInstallClick = async () => {
    setInstallingNative(true);
    setInstallNotice(null);
    try {
      const accepted = await onTriggerNativeInstall();
      if (accepted) {
        setInstallNotice('Đã gửi yêu cầu cài đặt ứng dụng Triều Cửu Long lên màn hình chính.');
      } else {
        setInstallNotice(
          'Bạn vừa đóng hộp thoại cài đặt nhanh. Bạn vẫn có thể xem hướng dẫn ảnh & video bên dưới bất kỳ lúc nào.'
        );
      }
    } finally {
      setInstallingNative(false);
    }
  };

  return (
    <div
      data-testid="install-guide-page"
      className="min-h-screen flex flex-col bg-[#F6F8FA] text-[#0F1E2E]"
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-[57px] bg-white/95 backdrop-blur-md border-b border-[#DCE4EC] px-4 lg:px-6 flex items-center justify-between gap-4">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onBackToMain();
          }}
          className="text-base sm:text-lg font-bold tracking-tight text-[#0C2340] whitespace-nowrap shrink-0"
        >
          Triều Cửu Long
        </a>

        <button
          type="button"
          onClick={onBackToMain}
          data-testid="install-guide-back-btn"
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#0369A1] bg-[#E0F2FE]/70 hover:bg-[#E0F2FE] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Về trang chính
        </button>
      </header>

      <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 py-6 sm:px-6 lg:px-8 space-y-8">
        {/* Hero & OS Switcher */}
        <section className="bg-white border border-[#DCE4EC] rounded-2xl p-5 sm:p-8 space-y-5 sm:space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
            <div className="space-y-3 min-w-0 flex-1">
              <div className="flex items-center sm:items-start gap-3.5 sm:gap-4 min-w-0">
                <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#0C2340] border border-[#DCE4EC] shrink-0 overflow-hidden flex items-center justify-center">
                  {!iconFailed ? (
                    <img
                      src="/pwa-192x192.png"
                      alt="Biểu tượng ứng dụng Triều Cửu Long"
                      referrerPolicy="no-referrer"
                      onError={() => setIconFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Smartphone className="w-7 h-7 sm:w-8 sm:h-8 text-white" aria-hidden="true" />
                  )}
                </div>

                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-semibold text-[#0369A1]">
                    Hướng dẫn cài đặt · Android &amp; iOS
                  </p>
                  <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-[#0C2340] text-balance leading-tight">
                    Cài đặt Triều Cửu Long ra màn hình chính
                  </h1>
                  <p className="hidden sm:block text-sm text-slate-600 max-w-2xl leading-relaxed pt-0.5">
                    Tra cứu mực nước, biểu đồ thủy triều và cảnh báo ngập nhanh chỉ với 1 chạm — chạy toàn màn hình không thanh địa chỉ, không cần tải tệp nặng.
                  </p>
                </div>
              </div>

              <p className="sm:hidden text-xs text-slate-600 leading-relaxed">
                Tra cứu mực nước, biểu đồ thủy triều và cảnh báo ngập nhanh chỉ với 1 chạm — chạy toàn màn hình không thanh địa chỉ, không cần tải tệp nặng.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
              {isInstalled ? (
                <div className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-[#0F766E] bg-teal-50 border border-teal-200 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Ứng dụng đã được cài đặt</span>
                </div>
              ) : isInstallable ? (
                <button
                  type="button"
                  disabled={installingNative}
                  onClick={() => void handleNativeInstallClick()}
                  data-testid="install-guide-native-btn"
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 text-sm font-semibold text-white bg-[#0369A1] hover:bg-[#0C2340] rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{installingNative ? 'Đang mở hộp thoại...' : 'Cài đặt nhanh 1 chạm'}</span>
                </button>
              ) : null}

              {/* OS Segmented Switcher */}
              <div
                role="tablist"
                aria-label="Chọn hệ điều hành điện thoại"
                className="inline-flex items-center p-1 bg-[#EEF2F6] rounded-xl w-full sm:w-auto"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedPlatform === 'android'}
                  data-testid="platform-tab-android"
                  onClick={() => setSelectedPlatform('android')}
                  className={`flex-1 sm:flex-initial min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    selectedPlatform === 'android'
                      ? 'bg-white text-[#0C2340] shadow-xs'
                      : 'text-slate-600 hover:text-[#0C2340]'
                  }`}
                >
                  Android (Chrome)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedPlatform === 'ios'}
                  data-testid="platform-tab-ios"
                  onClick={() => setSelectedPlatform('ios')}
                  className={`flex-1 sm:flex-initial min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    selectedPlatform === 'ios'
                      ? 'bg-white text-[#0C2340] shadow-xs'
                      : 'text-slate-600 hover:text-[#0C2340]'
                  }`}
                >
                  iOS (Safari)
                </button>
              </div>
            </div>
          </div>

          {installNotice && (
            <div
              role="status"
              className="text-xs sm:text-sm text-[#0F766E] bg-teal-50 border border-teal-200 rounded-xl px-4 py-3"
            >
              {installNotice}
            </div>
          )}

          {/* Clean unboxed platform summary & important browser notice */}
          <div className="pt-4 border-t border-[#DCE4EC] flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs sm:text-sm text-slate-600">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-[#0C2340]">Nền tảng đang xem: {guide.name}</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>Trình duyệt: {guide.browserLabel}</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>3 bước · ~15 giây</span>
            </div>
          </div>

          {showSamsungNotice && (
            <div
              role="region"
              aria-label="Lưu ý riêng cho Trình duyệt Samsung"
              data-testid="samsung-browser-install-notice"
              className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 sm:p-5 space-y-3 text-xs sm:text-sm text-[#0F1E2E]"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="font-bold text-amber-950">
                    Bạn đang dùng Trình duyệt Samsung — Khuyên cài qua Google Chrome
                  </div>
                  <p className="text-amber-900 leading-relaxed">
                    Nút cài nhanh trên Trình duyệt Samsung tự đóng gói WebAPK cũ khiến{' '}
                    <strong>Google Play Protect</strong> báo nhầm{' '}
                    <em>&ldquo;ứng dụng được xây dựng cho phiên bản Android cũ&rdquo;</em> (trang web
                    hoàn toàn an toàn, không dùng tệp APK). Để cài mượt không bị chặn, hãy chọn 1
                    trong 2 cách:
                  </p>
                  <ul className="space-y-1 text-amber-950 list-disc pl-5 leading-relaxed">
                    <li>
                      <strong>Cách 1 (Khuyên dùng):</strong> Mở trang này bằng{' '}
                      <strong>Google Chrome</strong> rồi nhấn nút <em>Cài đặt nhanh 1 chạm</em>.
                    </li>
                    <li>
                      <strong>Cách 2 (Ngay trên Samsung):</strong> Chạm menu{' '}
                      <strong>≡ (3 gạch góc dưới phải)</strong> → chọn{' '}
                      <strong>Thêm trang vào</strong> → <strong>Màn hình chờ</strong> (hoặc nếu
                      lỡ hiện cảnh báo, chạm <em>Chi tiết khác → Vẫn cài đặt</em>).
                    </li>
                  </ul>
                </div>
              </div>

              {chromeIntentUrl && (
                <div className="sm:pl-7 flex flex-wrap items-center gap-2.5">
                  <a
                    href={chromeIntentUrl}
                    data-testid="open-in-chrome-link"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0369A1] hover:bg-[#0C2340] rounded-xl transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Mở bằng Google Chrome</span>
                  </a>
                </div>
              )}
            </div>
          )}

          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-[#0C2340] bg-[#F0F9FF] border border-[#BAE6FD] rounded-xl px-4 py-3">
            <Info className="w-4 h-4 text-[#0369A1] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">{guide.importantNote}</p>
          </div>
        </section>

        {/* Section 1: Video Hướng Dẫn */}
        <section
          aria-labelledby="install-video-heading"
          className="bg-white border border-[#DCE4EC] rounded-2xl overflow-hidden"
        >
          <div className="px-5 py-4 sm:px-6 border-b border-[#DCE4EC] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2
                id="install-video-heading"
                className="text-base sm:text-lg font-bold text-[#0C2340]"
              >
                1. Video hướng dẫn cài đặt trên {guide.name}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Thời lượng {guide.videoDurationLabel} · Chạm nút phát hoặc chọn nhanh từng bước bên dưới để tua đến đúng thao tác.
              </p>
            </div>

            <button
              type="button"
              onClick={handleReplayVideo}
              className="inline-flex items-center gap-1.5 self-start sm:self-auto min-h-[40px] px-3 py-1.5 text-xs font-semibold text-[#0C2340] bg-[#F1F5F9] hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Phát từ đầu
            </button>
          </div>

          <div className="p-4 sm:p-6 space-y-4">
            <div className="max-w-4xl mx-auto space-y-4">
              <div className="relative rounded-xl overflow-hidden bg-[#0C2340] border border-[#1E3A5F] aspect-video w-full">
                <video
                  ref={videoRef}
                  key={guide.videoUrl}
                  data-testid="install-guide-video"
                  controls
                  playsInline
                  preload="auto"
                  poster={guide.posterUrl}
                  onTimeUpdate={(e) => {
                    const nextIdx = getStepIndexForVideoTime(e.currentTarget.currentTime);
                    setActiveVideoStep(nextIdx);
                  }}
                  className="w-full h-full object-contain bg-[#0C2340]"
                >
                  <source src={guide.videoUrl} type="video/mp4" />
                  Trình duyệt của bạn chưa hỗ trợ phát video MP4. Vui lòng xem hướng dẫn chi tiết bằng hình ảnh bên dưới.
                </video>
              </div>

              {/* Interactive video chapter buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {guide.steps.map((step, index) => {
                  const isActive = activeVideoStep === index;
                  return (
                    <button
                      key={`${guide.id}-chapter-${step.stepNumber}`}
                      type="button"
                      data-testid={`video-chapter-${step.stepNumber}`}
                      onClick={() => handleSeekToStep(step)}
                      className={`min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                        isActive
                          ? 'bg-[#E0F2FE]/70 border-[#0369A1] text-[#0C2340]'
                          : 'bg-[#FAFBFD] border-[#DCE4EC] text-slate-700 hover:border-[#0369A1]/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#0369A1]">
                          Bước {step.stepNumber} · {step.timestampLabel}
                        </div>
                        <div className="text-xs sm:text-sm font-semibold truncate">
                          {step.shortLabel}
                        </div>
                      </div>
                      <Play
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#0369A1] fill-current' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Hướng dẫn từng bước bằng hình ảnh */}
        <section aria-labelledby="install-images-heading" className="space-y-4">
          <div className="space-y-1">
            <h2
              id="install-images-heading"
              className="text-base sm:text-lg font-bold text-[#0C2340]"
            >
              2. Hướng dẫn chi tiết từng bước bằng hình ảnh ({guide.name})
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Chạm vào bất kỳ hình minh họa nào để phóng to rõ từng vị trí nút bấm trên màn hình điện thoại.
            </p>
          </div>

          <div
            data-testid="install-guide-steps-grid"
            className="grid grid-cols-1 md:grid-cols-3 gap-5"
          >
            {guide.steps.map((step) => {
              const imgFailed = Boolean(failedImages[step.imageUrl]);
              return (
                <article
                  key={`${guide.id}-step-${step.stepNumber}`}
                  data-testid={`install-step-card-${step.stepNumber}`}
                  className="bg-white border border-[#DCE4EC] rounded-2xl overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => setZoomedStep(step)}
                    aria-label={`Phóng to hình minh họa Bước ${step.stepNumber}: ${step.title}`}
                    className="relative group block w-full bg-[#F1F5F9] aspect-[3/4] overflow-hidden border-b border-[#DCE4EC] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0369A1]"
                  >
                    {!imgFailed ? (
                      <img
                        src={step.imageUrl}
                        alt={step.imageAlt}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [step.imageUrl]: true }))
                        }
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#E2E8F0] to-[#F1F5F9]">
                        <Smartphone className="w-10 h-10 text-[#0369A1] mb-3" aria-hidden="true" />
                        <span className="text-sm font-semibold text-[#0C2340]">
                          Bước {step.stepNumber}: {step.shortLabel}
                        </span>
                      </div>
                    )}

                    <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0C2340]/80 backdrop-blur-xs rounded-lg">
                      <Maximize2 className="w-3 h-3" aria-hidden="true" />
                      Phóng to
                    </span>
                  </button>

                  <div className="p-4 sm:p-5 flex-1 flex flex-col space-y-2.5">
                    <div className="text-xs font-semibold text-[#0369A1]">
                      Bước {step.stepNumber} / 3
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-[#0C2340] leading-snug">
                      {step.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed flex-1">
                      {step.description}
                    </p>
                    <p className="pt-2.5 border-t border-[#EEF2F6] text-xs text-slate-500 leading-relaxed">
                      <strong className="text-[#0C2340]">Mẹo:</strong> {step.tip}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Section 3: Giải đáp nhanh */}
        <section
          aria-labelledby="install-faq-heading"
          className="bg-white border border-[#DCE4EC] rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <h2 id="install-faq-heading" className="text-base sm:text-lg font-bold text-[#0C2340]">
            Câu hỏi thường gặp khi cài đặt
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1 text-xs sm:text-sm">
            <div className="space-y-1.5">
              <h3 className="font-semibold text-[#0C2340]">
                Cài đặt có tốn bộ nhớ điện thoại không?
              </h3>
              <p className="text-slate-600 leading-relaxed">
                Gần như không đáng kể (dưới 2 MB). Ứng dụng chạy theo chuẩn Web App hiện đại nên mở cực nhanh và luôn tự cập nhật lịch thủy triều mới nhất.
              </p>
            </div>

            <div className="space-y-1.5">
              <h3 className="font-semibold text-[#0C2340]">
                Tại sao máy Samsung lại hiện cảnh báo Google Play Protect?
              </h3>
              <p className="text-slate-600 leading-relaxed">
                Do Trình duyệt Samsung tự đóng gói lối tắt WebAPK theo chuẩn cũ nên Play Protect cảnh báo nhầm. Hãy mở trang bằng <strong>Google Chrome</strong> để cài sạch hoàn toàn, hoặc trong Samsung bấm <strong>≡ → Thêm trang vào → Màn hình chờ</strong>.
              </p>
            </div>

            <div className="space-y-1.5">
              <h3 className="font-semibold text-[#0C2340]">
                Vì sao trên iPhone tôi không thấy nút Thêm vào MH chính?
              </h3>
              <p className="text-slate-600 leading-relaxed">
                Khả năng cao bạn đang mở link từ trình duyệt bên trong Zalo, Messenger hoặc Facebook. Hãy chọn dấu ba chấm góc trên/dưới và bấm <strong>Mở bằng Safari</strong> rồi làm lại từ Bước 1.
              </p>
            </div>

            <div className="space-y-1.5">
              <h3 className="font-semibold text-[#0C2340]">
                Muốn gỡ bỏ ứng dụng thì làm thế nào?
              </h3>
              <p className="text-slate-600 leading-relaxed">
                Chỉ cần nhấn giữ biểu tượng <strong>Triều CL</strong> trên màn hình chính điện thoại và chọn Gỡ cài đặt / Xóa dấu trang như bất kỳ ứng dụng thông thường nào.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="mt-4 py-5 px-4 sm:px-6 border-t border-[#DCE4EC] bg-white">
        <div className="max-w-[1160px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>Triều Cửu Long — Lịch Thủy Triều ĐBSCL &amp; Miền Nam</span>
          <button
            type="button"
            onClick={onBackToMain}
            className="font-semibold text-[#0369A1] hover:text-[#0C2340] transition-colors"
          >
            Quay lại xem lịch thủy triều →
          </button>
        </div>
      </footer>

      {/* Accessible Image Lightbox Modal */}
      {zoomedStep && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Hình phóng to Bước ${zoomedStep.stepNumber}`}
          data-testid="install-image-lightbox"
          onClick={() => setZoomedStep(null)}
          className="fixed inset-0 z-50 bg-[#081829]/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl overflow-hidden border border-[#DCE4EC] shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-[#DCE4EC] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[#0369A1]">
                  {guide.name} · Bước {zoomedStep.stepNumber} / 3
                </div>
                <div className="text-sm font-bold text-[#0C2340] truncate">
                  {zoomedStep.title}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setZoomedStep(null)}
                data-testid="install-lightbox-close"
                aria-label="Đóng hình phóng to"
                className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-lg text-slate-600 hover:text-[#0C2340] hover:bg-slate-100 transition-colors shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="bg-[#F1F5F9] max-h-[70vh] overflow-auto flex items-center justify-center p-3">
              <img
                src={zoomedStep.imageUrl}
                alt={zoomedStep.imageAlt}
                referrerPolicy="no-referrer"
                className="max-h-[65vh] w-auto rounded-lg object-contain"
              />
            </div>
            <div className="px-4 py-3 bg-white border-t border-[#DCE4EC] text-xs sm:text-sm text-slate-600 leading-relaxed">
              {zoomedStep.description}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
