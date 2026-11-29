# Değişiklik günlüğü

[English](CHANGELOG.md) · [README](README.tr.md)

Yayımlanan tüm sürümler, en yeni en üstte. Her sürüm kendi sürüm sayfasına bağlanır. “Eklenti” tarayıcı eklentisidir; ayrı sürümlenir ve Chrome Web Store ile Firefox Eklentileri üzerinden güncellenir.

## [0.22.6](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.6) · 2026-11-29 · eklenti 0.12.3
- Eklenti, kendiliğinden oynayan küçük önizlemeler yerine ana videoyu seçiyor; düğme artık tıklamaya giderken kaybolmuyor.
- Daha sade İndir düğmesi ve menüsü: tek ince hap, her kalite için bir satır ve “hemen indir” ile “sonra ekle” düğmeleri.
- %125 ve %150 ekran ölçeğinde daha net simgeler.

## [0.22.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.5) · 2026-11-29 · eklenti 0.12.2
- Bağlantı sayısını sınırlayan sunucular (HTTP 429/503) artık indirmeyi düşürmüyor: indirme daha az bağlantı kullanıyor, sunucunun istediği kadar bekliyor ve inmiş her parçayı koruyor.
- Böyle bir sınırı olmayan sunuculardan indirmeler değişmedi.

## [0.22.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.4) · 2026-11-29 · eklenti 0.12.2
- Bitmemiş parçalar artık indirme klasörünün içindeki gizli bir çalışma klasöründe duruyor; klasörde yalnızca bitmiş dosyalar görünüyor.
- İndirmeler her kapanıştan sonra (kapatma, güncelleme, çökme, elektrik kesintisi) kendiliğinden sürüyor. Duraklatılanlar duraklatılmış kalıyor.
- Akış videosu indirmesi iptal edilince geçici parçaları da siliniyor.

## [0.22.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.3) · 2026-11-28 · eklenti 0.12.2
- Ayarlar'da yuvarlak topuz yerine yamuk işaret gösteren anahtarlar düzeltildi.

## [0.22.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.2) · 2026-11-28 · eklenti 0.12.2
- Eski artık parçalar (`.previous-…` dosyaları) ilk açılışta silinir ve açılan yer bir kez gösterilir.
- Yeni artıklar birikmiyor: indirme bitince, iptal edilince ya da listeden kaldırılınca siliniyorlar.

## [0.22.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.1) · 2026-11-28 · eklenti 0.12.2
- İndirme motoru gözetleniyor; durursa ya da başlamazsa birkaç saniyede yeniden başlatılıyor.
- İnen ya da sırada bekleyen indirmeler güncelleme veya yeniden başlatmadan sonra sürüyor.
- Daha düzenli liste: hizalı ilerleme çubukları ve cümle gibi okunan “Aynı anda en fazla [N] indirme”.

## [0.22.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.0) · 2026-11-28 · eklenti 0.12.2
- Yeniden tasarlanan Ayarlar: tek sütun, arama kutusu, kendiliğinden kaydetme, daha net zamanlayıcı ve − / + ile hız sınırı.
- Yeni tepsi paneli ve indirme başına tek satırlık geçmiş penceresi.

## [0.21.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.21.0) · 2026-11-28 · eklenti 0.12.2
- Yeni Yoğun liste düzeni (artık varsayılan): indirme başına tek satır, aynı anda yaklaşık üç kat fazla indirme görünür.
- “Aynı anda” artık bir kutu ve bir sayı (1–20); yeni kurulumlar 6 ile başlar.

## [0.20.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.5) · 2026-11-28 · eklenti 0.12.2
- Aynı dosya başka bir sunucudan gelince indirme artık düşmüyor ya da sıfırdan başlamıyor: baytlar karşılaştırılır, tutarsa indirme sürer.
- Aynı anda çok indirme, boş bağlantı beklerken artık düşmüyor.

## [0.20.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.4) · 2026-11-28 · eklenti 0.12.2
- Aynı anda süren indirmeler daha çok bağlantı paylaşıyor; toplam hız daha yüksek (her dosyayı sınırlayan bir sitede denemede yaklaşık %60).

## [0.20.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.3) · 2026-11-27 · eklenti 0.12.2
- Eklentinin indirme paneli başka indirmeler sürerken bile hemen açılıyor; bağlantılar adil paylaşılıyor.
- Yeni güncelleme ayarları: “Açılışta denetle” ve “Şimdi denetle”.

## [0.20.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.2) · 2026-11-27 · eklenti 0.12.2
- Süresi dolan video adresleri kendiliğinden yenileniyor; indirme kayıtlı parçadan sürüyor.
- Yeni “Başarısızları yeniden dene” düğmesi.

## [0.20.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.1) · 2026-11-16 · eklenti 0.12.2
- İndirmeler, kendi “Hypernab” klasörü olmadan doğrudan İndirilenler klasörüne gidiyor.

## [0.20.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.0) · 2026-11-08 · eklenti 0.12.2
- Bilgisayarı daha az yoruyor: tepside daha az bellek, daha ucuz uzun liste ve daha sessiz eklenti. İndirme hızı aynı.

## [0.19.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.19.0) · 2026-11-06 · eklenti 0.11.1
- Liste için tek eylem çubuğu (seç, duraklat, sürdür, iptal, kaldır) ve listeden kaldırmada Geri al.
- Kuyruk kalktı: “Sonra ekle” artık yalnızca “şimdi başlatma” demek.

## [0.18.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.18.0) · 2026-11-06 · eklenti 0.11.1
- Tarayıcı eklentisini eklemek tek tık: uygulama tarayıcın için doğru mağaza sayfasını açar.
- Eski elle kurma kaldırıldı.

## [0.17.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.17.1) · 2026-11-04 · eklenti 0.11.1
- Arapça uygulama dillerine katıldı; arayüz sağdan sola, tamamen yansıtılmış.

## [0.17.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.17.0) · 2026-11-04 · eklenti 0.11.1
- İspanyolca, Almanca, Fransızca, Rusça ve Portekizce uygulama dillerine katıldı.

## [0.16.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.5) · 2026-11-03 · eklenti 0.11.1
- Hız sınırı yeniden açıkta; her Ayarlar bölümünün kendi “Varsayılana döndür” düğmesi var.

## [0.16.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.4) · 2026-11-03 · eklenti 0.11.1
- Yaklaşık yarı yüksekliğinde bir Ayarlar sayfası; nadiren gereken seçenekler “Daha fazla ayar”da.

## [0.16.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.3) · 2026-11-03 · eklenti 0.11.1
- Medya motorunun indirmeleri kaldığı yerden devam ediyor.
- İptal edince yarım dosyalar siliniyor.
- Altyazı varsayılan olarak videoya gömülüyor, yanında ek `.srt` çıkmıyor.

## [0.16.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.2) · 2026-11-02 · eklenti 0.11.1
- Uygulama artık Chrome Web Store'daki eklentiyi tanıyor.

## [0.16.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.1) · 2026-11-02 · eklenti 0.11.1
- Gizlilik temizliği: tarayıcıda ziyaret edilen sayfalara ait iz kalmıyor; gizlilik metni neyin saklandığını tam söylüyor.
- Eklenti daha az izin istiyor.

## [0.16.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.0) · 2026-11-02 · eklenti 0.11.0
- Yeni: bir bağlantıya sağ tıklayıp “Hypernab ile indir”i seçebilirsin.
- Tarayıcının kendi dosya indirmelerini otomatik devralma kaldırıldı; eklenti daha az izin istiyor.
- Gizlilik politikası eklendi.

## [0.15.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.15.0) · 2026-11-02 · eklenti 0.10.0
- Aynı anda en çok 100 bağlantı eklenebiliyor.
- İsteğe bağlı pano önerisi ve yeni indirmeleri türüne göre klasörlere ayırma (ikisi de varsayılan kapalı).

## [0.14.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.14.0) · 2026-11-02 · eklenti 0.9.0
- Uygulama ve eklenti İngilizce ve Türkçe geliyor, Windows'un dilini izliyor.
- Altyazı dili 30 dilde tanınıyor, eski metin kodlamaları doğru okunuyor.

## [0.13.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.13.1) · 2026-11-01 · eklenti 0.8.1
- Yakalama kapalıyken araç çubuğu simgesi kırmızı çizgili gri oluyor.
- Dosya yakalama penceresi baktığın tarayıcı penceresinin ortasında açılıyor.

## [0.13.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.13.0) · 2026-11-01 · eklenti 0.8.0
- Açılır pencere kalktı: araç çubuğu simgesine tıklamak yakalamayı açıp kapatıyor, sağ tık menü açıyor.
- Yeni eklenti ayarlar sayfası.

## [0.12.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.2) · 2026-11-01 · eklenti 0.7.0
- Altyazılı videolar için isteğe bağlı “mkv olarak kaydet”; VLC varsayılan altyazıyı kendiliğinden açar.

## [0.12.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.1) · 2026-10-31 · eklenti 0.7.0
- Varsayılan altyazı seçimi iyileşti: yalnızca yabancı cümleler içeren kısa parça artık varsayılan olmuyor.

## [0.12.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.0) · 2026-10-31 · eklenti 0.7.0
- Varsayılan altyazı dilini ve ses dilini seçebilirsin; oynatıcıda çalan ses önceden seçili geliyor.
- Sayfadaki indirme paneli yeniden tasarlandı ve koyu/açık temayı izliyor.

## [0.11.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.3) · 2026-10-31 · eklenti 0.6.2
- Adı olmayan altyazı dosyaları kelimelerinden tanınıyor; tam uzunluktaki parça varsayılan oluyor; varsayılan altyazı yan `.srt` olarak da yazılabiliyor.

## [0.11.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.2) · 2026-10-31 · eklenti 0.6.2
- Videoda birden çok ses varsa (örneğin dublaj ve orijinal) sesi seçebilirsin; videoyu yeniden taramak için Yenile düğmesi var.
- Hız sınırı çalışan indirmelere hemen uygulanıyor; HLS indirmeleri duraklatmadan sonra biten parçaları koruyor.

## [0.11.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.0) · 2026-10-30 · eklenti 0.6.0
- Tarayıcının dosya indirmeleri Hypernab'a verilebiliyordu (bu özellik 0.16.0'da sağ tık öğesiyle değiştirildi).

## [0.10.25](https://github.com/dubreuil0/hypernab/releases/tag/v0.10.25) · 2026-10-30
- Güncelleme akışını denemek için sürüm. Davranış değişikliği yok.

## [0.10.24](https://github.com/dubreuil0/hypernab/releases/tag/v0.10.24) · 2026-10-30
- Güncelleme desteği: yeni sürümler sürüm sayfasından denetlenir ve SHA-512 özetiyle doğrulanır.
