# Hypernab

[English](README.md)

**Hypernab, tarayıcıda izlediğin videoyu seçtiğin kalitede tek tıkla bilgisayarına indirir.** Videoyu bir tarayıcı eklentisi bulur, ücretsiz bir Windows uygulaması hızla indirir; indirme kesilirse kaldığı yerden sürer. Dosyaların bilgisayarında kalır: hesap yok, bulut yok, izleme yok.

**Sürüm:** uygulama 0.22.6 · eklenti 0.12.3 · Windows 10/11 (x64)

## Ne yapar?

- **Hızlı ve kaldığı yerden süren indirme.** Dosya aynı anda birkaç parça hâlinde iner; duraklatma ya da bağlantı kopmasından sonra kaldığı yerden devam eder.
- **Oynattığın videoyu yakalar.** Tarayıcıda bir video oynat, çıkan **İndir** düğmesine tıkla ve kaliteyi seç. Videoda birden çok ses ya da altyazı varsa onları da sen seçersin.
- **Herhangi bir bağlantıya sağ tıkla → Hypernab ile indir.** Her dosyada ve desteklenen her tarayıcıda çalışır.
- **Birçok bağlantı bir arada.** En çok 100 bağlantı yapıştır ya da bir oynatma listesinden istediğin bölümleri ekle.
- **Senin yönettiğin bir liste.** Aynı anda kaç indirme çalışacağını seç, indirmeleri sonraya zamanla, sürükleyip kendi sıranı ver, geçmişte ara.
- **Kendi kendine toparlanır.** Geçici hatalar yeniden denenir; çökme, güncelleme ya da elektrik kesintisinden sonra indirmeler sürer; bağlantı sayısını sınırlayan sunucularda indirme düşmek yerine yavaşlayarak devam eder.
- **İndirme klasörünü temiz tutar.** Bitmemiş parçalar gizli bir çalışma klasöründe durur; dosya ancak bitip denetlenince görünür. Eski sürümlerin artıkları silinir.
- **Senin dilin, senin görünümün.** İngilizce, Türkçe, İspanyolca, Almanca, Fransızca, Rusça, Portekizce ve Arapça; açık ve koyu tema.

## Başlarken

1. **Kurulum dosyasını indir:** [son sürümden](../../releases/latest) `Hypernab-Setup-<sürüm>.exe`.
2. **Çalıştır.** Kurulum dosyası henüz kod imzalı değil; Windows “bilinmeyen yayıncı” uyarısı gösterebilir: **Daha fazla bilgi → Yine de çalıştır**.
3. **Tarayıcı eklentisini ekle:**
   - Chrome, Edge, Brave, Opera ve diğer Chromium tabanlı tarayıcılar: [Chrome Web Store](https://chromewebstore.google.com/detail/decnigdaajpbapbcaieefjnjapeombpb)
   - Firefox: [Firefox Eklentileri](https://addons.mozilla.org/en-US/firefox/addon/hypernab-video-catcher/)

   İlk açılışta uygulama doğru mağaza sayfasını açmayı önerir. Tarayıcı, kendi “Ekle” düğmesine basmanı her zaman ister.

**Kullanım:** bir video oynat, yanındaki **İndir** hapına tıkla ve kaliteyi seç. Ya da bir bağlantıya sağ tıkla ve **Hypernab ile indir**i seç. Araç çubuğundaki Hypernab simgesine tıklamak yakalamayı açar ya da kapatır.

## Kısaca gizlilik

- Her şey bilgisayarında çalışır. Uygulama yalnızca `127.0.0.1` adresini dinler.
- Hesap yok, telemetri yok. İstediğin indirmeler (ve kapatabileceğin, GitHub'daki yeni sürüm denetimi) dışında hiçbir yere bir şey gönderilmez.
- Tarayıcı çerezleri yalnızca sen tıklayınca, yalnızca o tek adres için okunur; bellekte tutulur, hiç kaydedilmez.
- DRM korumalı içerik aşılmaz.

Tam politika: [PRIVACY.tr.md](PRIVACY.tr.md).

## Gereksinimler

Windows 10 ya da 11 (64 bit). Gerisi (yt-dlp, FFmpeg, ffprobe) kurulumla birlikte gelir.

## Bilmekte fayda var

- Her sitede çalışması garanti değildir; siteler değişir. Eklentinin ayarlar sayfasındaki düğme, çerez ve sorgu bilgisi içermeyen bir teşhis raporu kopyalar.
- Sayfanın yalnızca videonun üstüne çizdiği altyazılar yakalanamaz.
- Çeviriler henüz ana dili konuşan kişilerce gözden geçirilmedi.

<details>
<summary><b>Özellikler hakkında ayrıntılar</b></summary>

- **İndirme listesi.** Varsayılan düzen **Yoğun**dur (indirme başına tek satır); Kompakt ve Normal, Ayarlar → Genel → Düzen'de durur. “Aynı anda en fazla [N] indirme” bir kutu ve bir sayıdır (1–20); tik kalkarsa her indirme başlar. Duraklatma hiçbir şeyi silmez. İptal yalnızca o indirmenin yarım dosyalarını siler. Listeden kaldırmak dosyalara dokunmaz ve kısa süre geri alınabilir. “Sonra ekle”, henüz başlamayan bir indirme ekler; Sürdür onu başlatır. Zamanlayıcı seçilen saatte her şeyi sürdürür. **Başarısızları yeniden dene** başarısız her indirmeyi yeniden başlatır.
- **Ayarlar.** Tek sütun; her ayarın açıklaması görünür, bir arama kutusu var, her şey kendiliğinden kaydolur ve her bölümde “Varsayılana döndür” bulunur.
- **Parçalar ve sınırlar.** Bağlantı sayısı duruma göre ayarlanır; hız sınırı çalışan indirmeye hemen uygulanır. Sunucu “çok fazla bağlantı” dediğinde (HTTP 429/503) o indirme daha az bağlantı kullanır, sunucunun istediği kadar bekler ve inmiş her parçayı korur.
- **Otomatik toparlanma.** Geçici hatalardan sonra sınırlı, iptal edilebilir yeniden denemeler; yalnızca bozuk kısım yeniden iner. İnen ya da sırada bekleyen indirmeler, uygulama nasıl kapanmış olursa olsun (güncelleme, çökme, elektrik kesintisi) bir sonraki açılışta sürer. Duraklatılanlar duraklatılmış kalır. Yakalanan bir videonun indirme adresinin süresi dolarsa uygulama videonun sayfasından yenisini alır ve dosya aynıysa kayıtlı parçadan devam eder.
- **Temiz klasör.** Bitmemiş parçalar (`.part`, `.ranges.json`, akış parçaları) indirme klasörü içindeki gizli `.hypernab-work` klasöründe durur. Eski `.previous-…` artıkları yeni sürümün ilk açılışında silinir ve açılan yer bir kez gösterilir. İndirme motoru gözetlenir; durursa birkaç saniyede yeniden başlatılır.
- **Akışlar ve denetimler.** HLS ve ayrı görüntü/ses akışları FFmpeg ile birleştirilir, ffprobe ile doğrulanır. Dosyalar gerçek adıyla kaydedilir, boyut ve yapı denetlenir; Windows'un “internetten indirildi” işareti eklenir. Var olan dosyaların üzerine hiçbir zaman yazılmaz.
- **Ses ve altyazı.** Oynatıcıda çalan ses önceden seçilir; ses dili tercihi de seçebilirsin. Altyazı varsayılan olarak videoya gömülür; yan `.srt`, ikisi birden ya da hiçbiri de seçilebilir. İstersen video mkv olarak kaydedilir; böylece VLC varsayılan altyazıyı kendiliğinden açar.
- **Birden çok bağlantı.** Bağlantı kutusunun yanındaki düğme her satıra bir bağlantı olacak şekilde en çok 100 bağlantı alır. İstersen (Ayarlar → Masaüstü, varsayılan kapalı) uygulama, penceresi öne gelince panoda bulduğu bağlantıları eklemeyi önerir.
- **Klasörler ve adlar.** Her alfabede güvenli Windows dosya adları. Tek bir anahtar yeni indirmeleri Video, Music, Images, Documents, Archives, Programs ve Other klasörlerine ayırır (inmiş dosyalar taşınmaz).
- **Tepsi.** Toplam hız, “aynı anda” ayarı ve indirme başına bir satır içeren hızlı panel; birini ya da hepsini duraklat/sürdür.
- **Kaynakları az kullanır.** Bulanıklık, büyük gölge ya da bitmeyen animasyon yok; ana pencere yalnızca gösterilince kurulur.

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
