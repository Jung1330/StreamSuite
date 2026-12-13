import { Lang } from "./types";

const tr = {
  appTagline: "%100 Yerel • Çevrimdışı",
  privacyNote: "Dosyalarınız asla internete yüklenmez; tüm işlemler cihazınızda gerçekleşir.",
  tabs: {
    merge: {
      label: "PDF Birleştir",
      title: "PDF Birleştir",
      desc: "Birden fazla PDF dosyasını sürükleyip bırakın, sırasını düzenleyin ve tek bir PDF olarak kaydedin.",
    },
    split: {
      label: "PDF Böl & Çıkar",
      title: "PDF Böl & Sayfa Çıkar",
      desc: "Belirli sayfa aralıklarını çıkarın veya her sayfayı ayrı bir PDF dosyası olarak kaydedin.",
    },
    organize: {
      label: "Sayfa Düzenle",
      title: "Sayfa Düzenle (Sırala / Sil / Döndür)",
      desc: "Sayfa önizlemelerini sürükle-bırak ile yeniden sıralayın, 90°/180°/270° döndürün veya silin.",
    },
    compress: {
      label: "PDF Sıkıştır",
      title: "PDF Sıkıştır",
      desc: "Gereksiz nesneleri temizleyip akışları yeniden sıkıştırarak PDF dosya boyutunu küçültün.",
    },
    images: {
      label: "Görsel → PDF",
      title: "Görsel → PDF Dönüştürücü",
      desc: "PNG, JPG veya WebP görsellerini sıralayıp tek bir PDF belgesine dönüştürün.",
    },
    pdfToImages: {
      label: "PDF → Görsel",
      title: "PDF → Görsel (PNG / JPG)",
      desc: "PDF sayfalarını seçtiğiniz DPI ve kalitede PNG veya JPG görselleri olarak dışa aktarın.",
    },
    watermark: {
      label: "Filigran & Numara",
      title: "Filigran & Sayfa Numarası",
      desc: "Tüm sayfalara şeffaf metin filigranı veya otomatik sayfa numarası (1 / N) ekleyin.",
    },
    protect: {
      label: "Şifrele & Kaldır",
      title: "PDF Şifrele & Şifre Kaldır",
      desc: "PDF dosyanıza açılış şifresi koyun veya şifresi bilinen bir PDF'nin kilidini kalıcı olarak kaldırın.",
    },
  },
  common: {
    dropPdfMulti: "PDF dosyalarını buraya sürükleyip bırakın",
    dropPdfSingle: "Bir PDF dosyasını buraya sürükleyip bırakın",
    dropImages: "PNG, JPG veya WebP görsellerini buraya sürükleyip bırakın",
    orClickBrowse: "veya dosya seçmek için tıklayın",
    releaseToDrop: "Eklemek için bırakın",
    pages: "sayfa",
    files: "dosya",
    clearAll: "Temizle",
    addMore: "Dosya Ekle",
    changeFile: "Dosya Değiştir",
    processing: "İşleniyor...",
    openFile: "Dosyayı Aç",
    showInFolder: "Klasörde Göster",
    successTitle: "İşlem Tamamlandı",
    moveUp: "Yukarı taşı",
    moveDown: "Aşağı taşı",
    remove: "Kaldır",
    errorPrefix: "Hata:",
    onlyPdfAllowed: "Lütfen yalnızca .pdf uzantılı dosyalar seçin.",
    onlyImagesAllowed: "Lütfen yalnızca PNG, JPG veya WebP görselleri seçin.",
  },
  merge: {
    needTwo: "Birleştirmek için en az 2 PDF dosyası ekleyin.",
    action: "PDF'leri Birleştir & Kaydet",
    totalSummary: (files: number, pages: number, size: string) =>
      `${files} dosya • Toplam ${pages} sayfa • ${size}`,
  },
  split: {
    modeRanges: "Sayfa Aralığı Çıkar",
    modeEach: "Her Sayfayı Ayrı PDF Yap",
    rangeLabel: "Sayfa Aralığı",
    rangePlaceholder: "Örn: 1-3, 5, 8-10",
    rangeHint: (total: number) => `1 ile ${total} arasında virgülle ayrılmış sayfa veya aralık girin.`,
    presetFirstHalf: "İlk Yarı",
    presetSecondHalf: "İkinci Yarı",
    presetOdd: "Tek Sayfalar",
    presetEven: "Çift Sayfalar",
    eachHint: (total: number) =>
      `Seçeceğiniz klasöre ${total} adet tek sayfalık PDF dosyası kaydedilecektir.`,
    actionRanges: "Seçili Sayfaları Kaydet",
    actionEach: "Klasör Seç & Tüm Sayfaları Ayır",
    filesCreated: (count: number) => `${count} ayrı PDF dosyası oluşturuldu`,
  },
  organize: {
    rotateAll: "Tümünü +90° Döndür",
    resetAll: "Sıfırla",
    pageLabel: (n: number) => `Sayfa ${n}`,
    deletedBadge: "Silinecek",
    restore: "Geri Al",
    delete: "Sil",
    rotate90: "+90°",
    dragHint: "Kartları sürükleyip bırakarak sayfa sırasını değiştirebilirsiniz.",
    loadingPreviews: "Sayfa önizlemeleri oluşturuluyor...",
    summary: (kept: number, total: number, rotated: number) =>
      `${kept} / ${total} sayfa korunacak • ${rotated} sayfa döndürüldü`,
    action: "Değişiklikleri Kaydet",
    atLeastOne: "En az 1 sayfa korunmalıdır.",
  },
  compress: {
    action: "PDF'i Sıkıştır & Kaydet",
    beforeLabel: "Önceki Boyut",
    afterLabel: "Yeni Boyut",
    savedLabel: (pct: string) => `%${pct} tasarruf`,
    alreadyOptimal: "Dosya zaten optimum düzeyde sıkıştırılmış.",
    hint: "Kullanılmayan nesneler temizlenir ve içerik akışları maksimum Flate sıkıştırması ile yeniden paketlenir.",
  },
  images: {
    pageSizeLabel: "Sayfa Boyutu",
    sizeA4: "A4 (Standart)",
    sizeFit: "Görsel Boyutuna Uydur",
    action: "PDF Oluştur & Kaydet",
    totalSummary: (count: number, size: string) => `${count} görsel • ${size}`,
  },
  pdfToImages: {
    scopeAll: "Tüm Sayfalar",
    scopeRange: "Sayfa Aralığı",
    rangePlaceholder: "Örn: 1-3, 5",
    formatLabel: "Format",
    dpiLabel: "Çözünürlük (DPI)",
    qualityLabel: "JPG Kalitesi",
    exportAction: "Klasör Seç & Dışa Aktar",
    exportingProgress: (current: number, total: number) =>
      `Sayfa ${current} / ${total} dışa aktarılıyor...`,
    exportedCount: (count: number, fmt: string) =>
      `${count} adet ${fmt.toUpperCase()} görseli kaydedildi`,
    encryptedWarning:
      "Bu PDF şifreli görünüyor. Önce 'Şifrele & Kaldır' sekmesinden şifresini kaldırın.",
  },
  watermark: {
    watermarkSection: "Metin Filigranı",
    pageNumbersSection: "Sayfa Numaraları",
    textLabel: "Filigran Metni",
    textPlaceholder: "Örn: GİZLİ, TASLAK, KOPYA",
    opacityLabel: "Şeffaflık",
    angleLabel: "Açı",
    fontSizeLabel: "Yazı Boyutu",
    colorLabel: "Renk",
    colorGray: "Gri",
    colorRed: "Kırmızı",
    colorBlue: "Mavi",
    colorDark: "Koyu",
    positionLabel: "Konum",
    positions: {
      "bottom-left": "Alt Sol",
      "bottom-center": "Alt Orta",
      "bottom-right": "Alt Sağ",
      "top-left": "Üst Sol",
      "top-center": "Üst Orta",
      "top-right": "Üst Sağ",
    },
    formatLabel: "Biçim",
    formatXofN: "1 / N",
    formatX: "1, 2, 3...",
    action: "Uygula & Kaydet",
    needOne: "En az bir seçenek (Filigran veya Sayfa Numarası) aktif olmalıdır.",
  },
  protect: {
    modeProtect: "PDF Şifrele",
    modeUnlock: "Şifre Kaldır",
    encryptedBadge: "Şifreli PDF",
    unlockedBadge: "Şifresiz PDF",
    passwordLabel: "Açılış Şifresi",
    passwordPlaceholder: "Güçlü bir şifre girin",
    confirmLabel: "Şifre Tekrar",
    confirmPlaceholder: "Şifreyi tekrar girin",
    currentPasswordLabel: "Mevcut PDF Şifresi",
    currentPasswordPlaceholder: "PDF açılış şifresini girin",
    passwordMismatch: "Girilen şifreler eşleşmiyor.",
    passwordEmpty: "Lütfen bir şifre girin.",
    protectAction: "PDF'i Şifrele & Kaydet",
    unlockAction: "Şifreyi Kaldır & Kaydet",
    protectHint:
      "128-bit standart PDF şifrelemesi uygulanır; dosyayı açmak için belirlediğiniz şifre istenir.",
    unlockHint:
      "Doğru şifre girildiğinde kilit kalıcı olarak kaldırılır ve yeni şifresiz PDF kaydedilir.",
    alreadyEncrypted: "Bu PDF zaten şifreli. Kilidini açmak için 'Şifre Kaldır' moduna geçin.",
    notEncrypted: "Bu PDF şifreli değil. Şifre eklemek için 'PDF Şifrele' moduna geçin.",
  },
};

const en: typeof tr = {
  appTagline: "100% Local • Offline",
  privacyNote: "Your files are never uploaded; all processing happens locally on your device.",
  tabs: {
    merge: {
      label: "Merge PDF",
      title: "Merge PDF",
      desc: "Drag and drop multiple PDF files, reorder them as needed, and save as a single PDF.",
    },
    split: {
      label: "Split & Extract",
      title: "Split PDF & Extract Pages",
      desc: "Extract specific page ranges or split every page into its own separate PDF file.",
    },
    organize: {
      label: "Organize Pages",
      title: "Organize Pages (Reorder / Delete / Rotate)",
      desc: "Drag and drop page thumbnails to reorder, rotate by 90°/180°/270°, or delete pages.",
    },
    compress: {
      label: "Compress PDF",
      title: "Compress PDF",
      desc: "Strip unused objects and recompress streams to reduce PDF file size locally.",
    },
    images: {
      label: "Image → PDF",
      title: "Image → PDF Converter",
      desc: "Combine and reorder PNG, JPG, or WebP images into a single PDF document.",
    },
    pdfToImages: {
      label: "PDF → Image",
      title: "PDF → Image (PNG / JPG)",
      desc: "Export PDF pages as PNG or JPG images at your chosen DPI and quality.",
    },
    watermark: {
      label: "Watermark & Numbers",
      title: "Watermark & Page Numbers",
      desc: "Stamp customizable text watermarks and automatic page numbers (1 / N) onto every page.",
    },
    protect: {
      label: "Protect & Unlock",
      title: "Protect & Unlock PDF",
      desc: "Encrypt a PDF with an open password or permanently remove password protection.",
    },
  },
  common: {
    dropPdfMulti: "Drag & drop PDF files here",
    dropPdfSingle: "Drag & drop a PDF file here",
    dropImages: "Drag & drop PNG, JPG, or WebP images here",
    orClickBrowse: "or click to browse files",
    releaseToDrop: "Release to add files",
    pages: "pages",
    files: "files",
    clearAll: "Clear All",
    addMore: "Add Files",
    changeFile: "Change File",
    processing: "Processing...",
    openFile: "Open File",
    showInFolder: "Show in Folder",
    successTitle: "Completed",
    moveUp: "Move up",
    moveDown: "Move down",
    remove: "Remove",
    errorPrefix: "Error:",
    onlyPdfAllowed: "Please select .pdf files only.",
    onlyImagesAllowed: "Please select PNG, JPG, or WebP images only.",
  },
  merge: {
    needTwo: "Add at least 2 PDF files to merge.",
    action: "Merge & Save PDF",
    totalSummary: (files: number, pages: number, size: string) =>
      `${files} files • ${pages} pages total • ${size}`,
  },
  split: {
    modeRanges: "Extract Page Range",
    modeEach: "Split Every Page",
    rangeLabel: "Page Range",
    rangePlaceholder: "e.g. 1-3, 5, 8-10",
    rangeHint: (total: number) => `Enter comma-separated pages or ranges between 1 and ${total}.`,
    presetFirstHalf: "First Half",
    presetSecondHalf: "Second Half",
    presetOdd: "Odd Pages",
    presetEven: "Even Pages",
    eachHint: (total: number) =>
      `${total} separate single-page PDF files will be saved into the folder you choose.`,
    actionRanges: "Save Extracted Pages",
    actionEach: "Choose Folder & Split All",
    filesCreated: (count: number) => `${count} separate PDF files created`,
  },
  organize: {
    rotateAll: "Rotate All +90°",
    resetAll: "Reset",
    pageLabel: (n: number) => `Page ${n}`,
    deletedBadge: "Removed",
    restore: "Restore",
    delete: "Delete",
    rotate90: "+90°",
    dragHint: "Drag and drop cards to reorder pages.",
    loadingPreviews: "Rendering page thumbnails...",
    summary: (kept: number, total: number, rotated: number) =>
      `Keeping ${kept} / ${total} pages • ${rotated} rotated`,
    action: "Save Changes",
    atLeastOne: "At least 1 page must remain.",
  },
  compress: {
    action: "Compress & Save PDF",
    beforeLabel: "Original Size",
    afterLabel: "New Size",
    savedLabel: (pct: string) => `${pct}% saved`,
    alreadyOptimal: "This PDF is already optimally compressed.",
    hint: "Unused objects are pruned and content streams are re-encoded with maximum Flate compression.",
  },
  images: {
    pageSizeLabel: "Page Size",
    sizeA4: "A4 (Standard)",
    sizeFit: "Fit to Image Size",
    action: "Create & Save PDF",
    totalSummary: (count: number, size: string) => `${count} images • ${size}`,
  },
  pdfToImages: {
    scopeAll: "All Pages",
    scopeRange: "Page Range",
    rangePlaceholder: "e.g. 1-3, 5",
    formatLabel: "Format",
    dpiLabel: "Resolution (DPI)",
    qualityLabel: "JPG Quality",
    exportAction: "Choose Folder & Export",
    exportingProgress: (current: number, total: number) =>
      `Exporting page ${current} / ${total}...`,
    exportedCount: (count: number, fmt: string) =>
      `${count} ${fmt.toUpperCase()} image(s) saved`,
    encryptedWarning:
      "This PDF is password-protected. Unlock it first in the 'Protect & Unlock' tab.",
  },
  watermark: {
    watermarkSection: "Text Watermark",
    pageNumbersSection: "Page Numbers",
    textLabel: "Watermark Text",
    textPlaceholder: "e.g. CONFIDENTIAL, DRAFT, COPY",
    opacityLabel: "Opacity",
    angleLabel: "Angle",
    fontSizeLabel: "Font Size",
    colorLabel: "Color",
    colorGray: "Gray",
    colorRed: "Red",
    colorBlue: "Blue",
    colorDark: "Dark",
    positionLabel: "Position",
    positions: {
      "bottom-left": "Bottom Left",
      "bottom-center": "Bottom Center",
      "bottom-right": "Bottom Right",
      "top-left": "Top Left",
      "top-center": "Top Center",
      "top-right": "Top Right",
    },
    formatLabel: "Format",
    formatXofN: "1 / N",
    formatX: "1, 2, 3...",
    action: "Apply & Save",
    needOne: "Enable at least one option (Watermark or Page Numbers).",
  },
  protect: {
    modeProtect: "Protect PDF",
    modeUnlock: "Unlock PDF",
    encryptedBadge: "Encrypted PDF",
    unlockedBadge: "Unprotected PDF",
    passwordLabel: "Open Password",
    passwordPlaceholder: "Enter a strong password",
    confirmLabel: "Confirm Password",
    confirmPlaceholder: "Re-enter password",
    currentPasswordLabel: "Current PDF Password",
    currentPasswordPlaceholder: "Enter the PDF open password",
    passwordMismatch: "Passwords do not match.",
    passwordEmpty: "Please enter a password.",
    protectAction: "Protect & Save PDF",
    unlockAction: "Unlock & Save PDF",
    protectHint:
      "Applies standard 128-bit PDF encryption requiring this password to open the document.",
    unlockHint:
      "Permanently removes password protection and saves a new unlocked copy.",
    alreadyEncrypted: "This PDF is already encrypted. Switch to 'Unlock PDF' to remove its password.",
    notEncrypted: "This PDF is not encrypted. Switch to 'Protect PDF' to add a password.",
  },
};

export const translations = { tr, en };
export type Translations = typeof tr;

export function getTranslations(lang: Lang): Translations {
  return translations[lang];
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
