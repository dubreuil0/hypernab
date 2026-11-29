# Hypernab

[English](README.md)

**Hypernab, web sayfalarındaki videoları yakalayıp indiren ücretsiz bir Windows uygulaması ve tarayıcı eklentisidir.** Dosyaların bilgisayarında kalır: hesap yok, bulut yok, izleme yok.

**Sürüm:** uygulama 0.22.6 · eklenti 0.12.3 · Windows 10/11 (x64)

## Ne yapar?

- **Oynattığın videoyu yakalar.** Tarayıcıda bir video oynat, çıkan **İndir** düğmesine tıkla ve kaliteyi seç. Videoda birden çok ses ya da altyazı varsa onları da sen seçersin.
- **Herhangi bir bağlantıya sağ tıkla → Hypernab ile indir.** Her dosyada çalışır.
- **Birçok bağlantı bir arada.** En çok 100 bağlantı yapıştır ya da bir oynatma listesinden istediğin bölümleri ekle.
- **Senin yönettiğin bir liste.** Aynı anda kaç indirme çalışacağını seç, duraklat ve sürdür, indirmeleri sonraya zamanla, kendi sıranı ver, geçmişte ara.
- **Senin dilin, senin görünümün.** İngilizce, Türkçe, İspanyolca, Almanca, Fransızca, Rusça, Portekizce ve Arapça; açık ve koyu tema.

## Başlarken

1. **Kurulum dosyasını indir:** [son sürümden](../../releases/latest) `Hypernab-Setup-<sürüm>.exe`.
2. **Çalıştır.** Kurulum dosyası henüz kod imzalı değil; Windows “bilinmeyen yayıncı” uyarısı gösterebilir: **Daha fazla bilgi → Yine de çalıştır**.
3. **Tarayıcı eklentisini ekle:**
   - Chrome, Edge, Brave, Opera ve diğer Chromium tabanlı tarayıcılar: [Chrome Web Store](https://chromewebstore.google.com/detail/decnigdaajpbapbcaieefjnjapeombpb)
   - Firefox: [Firefox Eklentileri](https://addons.mozilla.org/en-US/firefox/addon/hypernab-video-catcher/)

   İlk açılışta uygulama doğru mağaza sayfasını açmayı önerir. Tarayıcı, kendi “Ekle” düğmesine basmanı her zaman ister.

**Kullanım:** bir video oynat, yanındaki **İndir** düğmesine tıkla ve kaliteyi seç. Ya da bir bağlantıya sağ tıkla ve **Hypernab ile indir**i seç. Araç çubuğundaki Hypernab simgesine tıklamak yakalamayı açar ya da kapatır.

## Kısaca gizlilik

- Her şey bilgisayarında çalışır. Uygulama yalnızca `127.0.0.1` adresini dinler.
- Hesap yok, telemetri yok. İstediğin indirmeler (ve kapatabileceğin, GitHub'daki yeni sürüm denetimi) dışında hiçbir yere bir şey gönderilmez.
- Tarayıcı çerezleri yalnızca sen tıklayınca, yalnızca o tek adres için okunur; bellekte tutulur, hiç kaydedilmez.
- DRM korumalı içerik aşılmaz.

Tam politika: [PRIVACY.tr.md](PRIVACY.tr.md).

## Gereksinimler

Windows 10 ya da 11 (64 bit). Gerisi (yt-dlp, FFmpeg, ffprobe) kurulumla birlikte gelir.

## Bilmekte fayda var

- Her sitede çalışması garanti değildir; siteler değişir. Eklentinin ayarlar sayfasındaki düğme, bir şey ters gidince paylaşabileceğin bir rapor kopyalar (çerez içermez).
- Sayfanın yalnızca videonun üstüne çizdiği altyazılar yakalanamaz.
- Çeviriler henüz ana dili konuşan kişilerce gözden geçirilmedi.

<details>
<summary><b>Özellikler hakkında ayrıntılar</b></summary>

- **İndirme listesi.** Varsayılan olarak indirme başına tek satır; Kompakt ve Normal düzenler Ayarlar → Genel → Düzen'de. Aynı anda kaç indirme çalışacağını sınırlayabilirsin (1–20). Duraklatma hiçbir şeyi silmez. İptal yalnızca o indirmenin bitmemiş dosyalarını siler. Listeden kaldırmak dosyalarına dokunmaz ve kısa süre geri alınabilir. “Sonra ekle”, bir indirmeyi başlatmadan ekler. İstersen seçtiğin saatte her şeyi başlatabilir, başarısız indirmelerin hepsini tek tıkla yeniden deneyebilirsin.
- **Ayarlar.** Her ayarın açıklamasıyla tek sayfa, bir arama kutusu, kendiliğinden kaydetme ve her bölüm için “Varsayılana döndür” düğmesi. Hız sınırı da koyabilirsin.
- **Bir şey ters giderse.** Kısa süreli hatalar kendiliğinden yeniden denenir. Çalışan ya da sırada bekleyen indirmeler uygulama bir sonraki açılışında yeniden başlar. Duraklatılanlar duraklatılmış kalır. Yakalanan bir videonun adresinin süresi dolarsa uygulama yenisini alır ve devam eder.
- **Temiz klasör.** Bitmemiş dosyalar indirme klasöründe gözden uzak tutulur; dosya ancak bitince görünür. Var olan dosyaların üzerine hiçbir zaman yazılmaz.
- **Ses ve altyazı.** Oynatıcıda çalan ses önceden seçilir, ses dilini de seçebilirsin. Altyazı varsayılan olarak videonun içine konur; ayrı bir altyazı dosyası, ikisi birden ya da hiçbiri de seçilebilir. İstersen video MKV olarak kaydedilir; böylece VLC varsayılan altyazıyı kendiliğinden gösterir.
- **Birden çok bağlantı.** Bağlantı kutusunun yanındaki düğme her satıra bir bağlantı olacak şekilde en çok 100 bağlantı alır. İstersen (Ayarlar → Masaüstü, varsayılan kapalı) uygulama panoda bulduğu bağlantıları eklemeyi önerir.
- **Klasörler ve adlar.** Dosya adları her alfabede Windows için güvenlidir. Tek bir anahtar yeni indirmeleri Video, Music, Images, Documents, Archives, Programs ve Other klasörlerine ayırır. Zaten sahip olduğun dosyalar taşınmaz.
- **Tepsi.** Toplam hızı, “aynı anda” ayarını ve indirme başına bir satırı gösteren küçük panel. Birini ya da hepsini duraklat veya sürdür.
- **Bilgisayarını yormaz.** Ağır efektler yok; ana pencere yalnızca açınca kurulur.
- **Akışlar.** Görüntü ve sesi ayrı parçalar hâlinde gelen videolar kendiliğinden birleştirilir ve denetlenir; Windows'un “internetten indirildi” işareti eklenir.

</details>

<details>
<summary><b>Eklentiyi kullanmak</b></summary>

- Açılır pencere yoktur. Araç çubuğu simgesine **tıklamak** yakalamayı açar ya da kapatır (kapalıyken simge gri ve üstü kırmızı çizgilidir, sayfalarda düğme çıkmaz, hiçbir şey yakalanmaz). **Sağ tık** bir menü açar: *Hypernab'ı aç*, *Bu sayfayı incele*, *Videoları yakala*, *Ayarlar ve teşhis*.
- Oynayan videonun yanındaki **İndir** düğmesi kaliteleri boyutlarıyla listeler: dolgulu düğme hemen indirir, çerçeveli düğme sonraya ekler. Sayfadaki **Yenile** düğmesi videoyu yeniden tarar. Hypernab, seçmediğin bir kaliteye sessizce geçmez.
- Bir bağlantıda **Hypernab ile indir**: tarayıcıda hiçbir şey duraklatılmaz, bekletilmez ya da izlenmez. Bir web sayfası bağlantısı (dosya değil) nedeniyle reddedilir. Sonuç araç çubuğu simgesinde kısa süre görünür (“OK”, “=” listede zaten var, ya da “!”; nedeni ipucunda). Uygulama kapalıysa açılır.
- Eklenti `downloads` izni istemez. Uygulamanın **Ayarlar** sayfasının üstündeki satır eklentinin uygulamaya ulaşıp ulaşmadığını gösterir; ulaşmadıysa onarım sunar.
- Geliştirme için: `npm run build:extensions`, `build/extensions` içinde Chromium ve Firefox paketlerini üretir. Chromium paketini *Paketlenmemiş öğe yükle* ile, Firefox paketini `about:debugging#/runtime/this-firefox` → *Geçici eklenti yükle* ile yükle.

</details>

<details>
<summary><b>Güncellemeler ve saklanan veriler</b></summary>

- **Güncellemeler.** Uygulama açıldıktan bir dakika sonra yeni sürümü bir kez denetler (Ayarlar → Masaüstü → Güncellemeler → “Açılışta denetle”, varsayılan açık; “Şimdi denetle” ve tepsi menüsü de çalışır). Yeni sürüm **onayın olmadan indirilmez**; onaylarsan arka planda iner. Kurmak için yeniden başlatma **yalnızca etkin indirme yokken** önerilir; motor önce güvenle durdurulur, listen ve ayarların korunur. Paket sürüm sayfasından gelir ve SHA-512 özetiyle doğrulanır.
- **Saklanan veriler.** İndirme listesi (`%APPDATA%\Hypernab\data` içindeki `queue.json`) her iş için dosya adını, durumu, klasörü, kaynak adresi, sayfa adresini (sorgusuz) ve User-Agent'ı tutar; geçmiş başlık, dosya adı, klasör, site, boyut ve zamanları tutar. **Çerezler ve diğer istek başlıkları hiç kaydedilmez.** Medya motoru (yt-dlp) için çerezler yalnızca o tek çalışma süresince kısa ömürlü geçici bir dosyaya yazılır ve bitince silinir. Kaldırınca veri klasörü kalır; her şeyi silmek için o klasörü sil.

</details>

<details>
<summary><b>Geliştiriciler için</b></summary>

Gereksinim: Node.js 22.13 ya da daha yenisi.

```
npm install
npm test                  # birim testleri
npm run check             # sözdizimi denetimi
npm run build:extensions  # eklenti paketleri
npm run dist              # Windows kurulum dosyası (dist/)
node scripts/e2e/desktop-smoke.js   # paketlenmiş uygulamanın uçtan uca denetimi
```

Metinler `public/strings.js` (İngilizce ve Türkçe) ve `public/lang/` içindedir; koda yeni metin yazılmaz. Her sürümden önce `node scripts/release/privacy-check.js --repo --package --history` çalıştırılır.

Geliştirici rehberi: [AGENTS.md](AGENTS.md) (genel bakış, depo haritası, kurallar) ve [docs/](docs/README.md).

</details>

## Diğer

[Değişiklik günlüğü](CHANGELOG.tr.md) · [Gizlilik politikası](PRIVACY.tr.md) · [Üçüncü taraf bildirimleri](THIRD_PARTY_NOTICES.md)

## Lisans

Tüm hakları saklıdır. Kurulum dosyası Electron, Node.js, yt-dlp ve FFmpeg'i değiştirilmeden içerir; lisansları için [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dosyasına bak.
