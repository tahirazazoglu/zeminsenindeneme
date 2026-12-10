# Zemin Senin

Üniversite tesisi rezervasyonu ve rezervasyona bağlı Kampüs Ağı için kapalı pilot.
Öğrenciler iOS ve Android uygulamasını, tesis görevlileri web panelini kullanır.
Pilot tesisleri, hesapları ve cüzdanı örnek verilerle çalışır.
Çiftlikköy kampüs haritası gerçek coğrafi veriyle çalışır ve oturum açmadan kullanılabilir.

| Dizin | Sorumluluk |
|---|---|
| `apps/mobile` | Expo öğrenci uygulaması |
| `apps/staff` | Next.js görevli paneli |
| `packages/pilot` | Ortak istemci, işlem tipleri ve biçimlendirme |
| `supabase` | Auth, veritabanı şeması, işlem fonksiyonları ve zamanlanmış mutabakat |
| `zemin-senin-mobil-platformu` | İlk gösterim için hazırlanan referans demo |

## Yerel kurulum

Docker, Node 24 ve npm gerekir. Yerel Supabase pilotu ayrı proje kimliğiyle 55321–55324 portlarını kullanır.

```sh
npm ci
npm run db:start
npm run db:seed
npm run staff -- --hostname 127.0.0.1
```

Panel [localhost:3100](http://localhost:3100) adresindedir. Mobil uygulamayı ayrı bir terminalden başlatın.

```sh
npm run mobile
```

Expo terminalinde iOS için `i`, Android için `a` ve web önizlemesi için `w` kullanılır. iOS simülatörü ve aynı bilgisayardaki web istemcisi, seed ile oluşturulan varsayılan API adresini kullanabilir. Android emülatörü için `apps/mobile/.env.local` içinde API adresini `http://10.0.2.2:55321` olarak ayarlayın. Fiziksel cihazdaki yerel test için erişilebilir bir test API adresi gerekir. Dahili pilot derlemelerinde pilot ortamının HTTPS API adresini kullanın.

Yerel öğrenci hesapları `ogrenci1@example.com` ve `ogrenci2@example.com`, görevli hesabı `gorevli@example.com`. Ekrandan giriş kodu isteyin ve kodu [yerel Mailpit](http://127.0.0.1:55324) üzerinden alın. Öğrenciler 1.000 TL test bakiyesiyle başlar. Görevli halı sahaya atanmıştır.

`db:seed` test hesaplarını, tesisleri ve yaklaşan örnek saatleri sağlar. Var olan bakiye ve kuralları sıfırlamaz. Eksik istemci ortam dosyalarını oluşturur. İstemciye yalnız yayımlanabilir Supabase anahtarı verilir.

## Telefon sunum demosu

GitHub’dan ilk kez alırken `demo/telefon` dalını seçin.

```sh
git clone --branch demo/telefon https://github.com/tahirazazoglu/zeminsenindeneme.git
cd zeminsenindeneme
npm ci
npm run demo:web
```

Terminalde yazan ağ adresini aynı Wi-Fi ağına bağlı iPhone veya Android’de açın. Başlangıç ekranındaki **Demoyu aç** düğmesi örnek öğrenci oturumunu başlatır. Burada 3D kampüs, tesis saatleri, rezervasyon, takım ilanları, hazır mesajlar ve fırsat kodu denenebilir. İşlemler tarayıcı oturumunda örnek veri üzerinde çalışır. Sayfayı yeniden yüklemek demoyu sıfırlar.

`npm run demo:web:build` yalnızca `dist/demo` klasörüne statik web çıktısı hazırlar. Başka bir ağdan açılacak bir sunum için bu klasörü HTTPS üzerinden sunun ve `/campus` gibi istemci rotalarını `index.html` dosyasına yönlendirin.

**Kampüs Ağı** paylaşımı doğrudan açık ilana gider. Pilot bağlantıları öğrenci oturumu ister. Telefon demosunda paylaşımı örnek ilanlarla deneyebilirsiniz. Demo sırasında oluşturulan ilanlar yalnızca açıldıkları oturumda bulunur.

Kurulu iOS ve Android sürümlerinin tarayıcıda da açılabilen bağlantılar paylaşması için mobil derlemede `EXPO_PUBLIC_WEB_URL` değişkenini aynı pilot veritabanına bağlı web uygulamasının HTTPS adresine ayarlayın. Bu ayar olmadan native paylaşım, uygulama bağlantısını kullanır.

## Git dalları

| Dal | Kapsam | Temel |
|---|---|---|
| `main` | Pilotun kabul edilen sürümü | |
| `feat/campus-map` | Harita verisi, görüntüleyici ve rota testleri | `main` |
| `feat/student-experience` | Öğrenci uygulaması, paylaşılan pilot API’si ve veritabanı migration’ları | `feat/campus-map` |
| `feat/staff-offers` | Görevli panelinde kampanya, kasa ve raporlama | `feat/student-experience` |
| `demo/telefon` | Telefon sunumunda kullanılan doğrulanmış sürüm | Geliştirme dallarından birleştirilir |

## Çiftlikköy kampüs haritası

Uygulama **Harita** sekmesinde açılır. Haritadaki **Rezervasyon yap** bağlantısı tesis rezervasyonuna, **Kampüs Ağı** ise takım ilanlarına ve başvurulara götürür. Misafirler haritayı ve **Tesisler → Kampüs rehberi** görünümünü oturum açmadan kullanabilir. Rehber, haritadaki spor tesislerini kategoriye göre filtreler. **Rezervasyon** görünümü tesis adını, saatlik test ücretini ve ilk boş saati birlikte gösterir. Rezervasyon ve ilan işlemleri için giriş gerekir. Harita, Expo web önizlemesindeki [`/campus`](http://127.0.0.1:8081/campus) adresinden doğrudan açılır. Harita geometrisi, arazi ve yaya ağı uygulamaya dahildir. WebGL kullanılamadığında aynı geometri düz haritada gösterilir.

- Bina tabanları, açık spor alanları ve yürüyüş ağı [OpenStreetMap katkıcılarından](https://www.openstreetmap.org/copyright) alınmıştır. 28 Kasım 2026 tarihli türetilmiş coğrafi veri `apps/mobile/campus/campus-data.json` dosyasında [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) kapsamında dağıtılır. Kaynak saha kimlikleri dosyanın `facilities` alanındadır.
- Arazi için 28 Kasım 2026’da erişilen [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) kullanılmıştır. Avrupa yükseklik verisi Avrupa Birliği tarafından finanse edilen Copernicus EU-DEM’i içerir. Küresel SRTM verisi U.S. Geological Survey tarafından sağlanır. [Veri kaynağı ve atıf koşulları](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
- Stadyum ve Vadi tesislerinin adları ve türleri üniversite kaynaklarıyla karşılaştırıldı. Açık haritada adı bulunmayan üç saha, spor dalı ve kampüs içindeki konumuyla adlandırıldı. Kapalı Yüzme Havuzu için üniversitenin parsel haritası ve kamuya açık konum kayıtları, OpenStreetMap bina iziyle karşılaştırıldı. İşaret yaklaşık bina konumunu gösterir. Diğer kapalı spor salonları üniversitenin rehberinden erişilebilir. [Üniversite tesis rehberi](https://sks.mersin.edu.tr/tr/idari/saglik-kultur-ve-spor-daire-baskanligi/hizmetlerimiz/sosyal-tesisler/spor-tesisleri/) · [Vadi tesis bilgileri](https://www.mersin.edu.tr/tr/akademik/iktisadi-ve-idari-bilimler-fakultesi/bolumler/kamu-yonetimi-bolumu/kurumsal/alt-yapi-olanaklari/) · [Üniversite parsel haritası](https://cdn.mersin.edu.tr/public/bulut/birim_2221/Sustainability_report/Sustainability_Report_2024.pdf#page=23) · [Havuz konum kaydı](https://www.yerler.tr/ilan/mersin-universitesi-kapali-yuzme-havuzu/)
- Bina yüksekliği haritada varsa kullanılır. Diğer yükseklikler kat başına 3 m, kat bilgisi de eksikse 8 m varsayımıyla gösterilir. Yaya rotası kayıtlı ve bağlantılı dış mekân yollarında hesaplanır. Rota uçları yol ağına oturtulur. Mesafe ve süre yaklaşıktır. Kampüs girişleri, tesis girişleri ve güzergâhın erişilebilirliği saha çalışması ister.
- **Konumum** seçilirse uygulama konum izni ister ve cihazda hesaplama yapar. Konum, sunucuya gönderilmez veya saklanmaz. Harici tarif bağlantısı yalnız tesis koordinatını Google Haritalar’a iletir. Harita bağlantısı bulunan pilot tesislerde harita, rezervasyon ve yaklaşan rezervasyon ayrıntıları arasında geçiş yapılabilir. Yerel örnek Vadi Halı Saha ve Vadi Tenis Kortları için bu bağlantıyı sağlar.

Pilot ortamında rezervasyon tesisi ile harita noktası, `pilot.facilities.campus_map_key` alanıyla eşleştirilir. Eşleştirmede `apps/mobile/campus/campus-data.json` içindeki `facilities[].id` değeri kullanılır. Her harita noktası tek rezervasyon kaydına bağlanabilir. Tesis yetkilisinin doğruladığı eşleştirmeleri girin. Yerel Vadi tenis kaydı altı açık toprak kortu içeren tesis grubunu temsil eder. Gerçek pilotta saat ve kort kapasitesi işletme tarafından doğrulanmalıdır. [Mersin Üniversitesi Sağlık Kültür ve Spor Daire Başkanlığı raporu](https://sks.mersin.edu.tr/bulut/birim_1379/arsiv/2024_Birim_Ic_Degerlendirme_Raporu.pdf)

Harita tasarımında açık kaynak [Gapwise](https://github.com/GapwiseHQ/gapwise/) ve [Campus Compass](https://github.com/JayeshRocks/Campus-Compass) örnekleri incelendi. 3B gösterim [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/examples/display-buildings-in-3d/) ile yapılır. `npm ci` yerel harita görüntüleyicisini hazırlar. `viewer.js` veya `viewer.css` düzenlendikten sonra `npm run campus:viewer` ile paketi yenileyin.

OpenStreetMap veri güncellemesi için kampüs sınırı ve spor alanlarının kaynak kimliklerini kontrol edip bölgeyi yeniden dışa aktarın.

```sh
curl -fLsS 'https://www.openstreetmap.org/api/0.6/map.json?bbox=34.5148,36.7782,34.5420,36.7942' -o /tmp/ciftlikkoy-osm.json
npm run campus:data -- /tmp/ciftlikkoy-osm.json
```

Arazi güncellemesi için Pillow kurulu bir Python ortamında dört z13 Terrarium karosunu toplu veriden alın ve sayısal olarak paketleyin.

```sh
mkdir -p /tmp/ciftlikkoy-dem
for x in 4881 4882; do
  for y in 3194 3195; do
    curl -fLsS "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/13/$x/$y.png" -o "/tmp/ciftlikkoy-dem/$x-$y.png"
  done
done
python3 scripts/build-campus-terrain.py /tmp/ciftlikkoy-dem
```

## Pilot davranışı

- Görevli tesis bazında saatleri açıp kapatır, rezervasyon penceresi, saatlik fiyat ve iptal süresini belirler. Mevcut rezervasyonlar fiyatı ve iptal süresini saklar.
- Öğrenci bir saatlik dilimi alır ve test ücreti düşer. Sunucu fiyat değişmişse yeni fiyat için tekrar onay ister. Uygun iptal dilimi tekrar açar, rezervasyon ücretini ve bağlı başvuru blokelerini iade eder.
- Her rezervasyondan bir ilan açılır. Başvuru tutarı en az 5 TL’dir. Başvuru reddedilirse bloke kalkar. Kabul kontenjan ayırır ve tutar başlangıca kadar blokede kalır. Dakikalık görev, kabul edilen tutarı 5 TL test hizmet bedeli ve ilan sahibinin payı olarak kaydeder. Kararsız başvuruları iade eder.
- Görevli bir tarih aralığında seçili günler ve saatler için toplu saat açabilir. Takvimde zaten bulunan saatler atlanır. Tek istekte en fazla 200 saat açılır.
- Görevli, başlamamış bir rezervasyonu gerekçe yazarak iptal edebilir (hava, bakım). Saat kapanır, öğrencinin ücreti ve ilandaki bütün katılım blokeleri iade edilir. Öğrenci uygulamada gerekçeyi görür. Saat takvimden yeniden yayımlanabilir.
- Her tesiste bir öğrencinin aynı anda tutabileceği başlamamış rezervasyon sayısı sınırlıdır (varsayılan 3, görevli 1–20 arası ayarlar).
- İlan sahibinin oyunculardan alacağı toplam tutar, hizmet bedelinden sonra saha ücretini aşamaz. Uygulama kişi başı üst sınırı ilan formunda gösterir.
- Öğrenci, onay bekleyen başvurusunu geri çekip blokesini hemen geri alabilir. İlan dolduğunda bekleyen diğer başvuruların blokesi de hemen iade edilir.
- Görevli paneli verileri sekme açıkken 30 saniyede bir yeniler. Bugün başlamış saatleri "Geçmiş" olarak ve rezervasyonların altında kabul edilen takım oyuncularını gösterir.
- Görevli, maçtan 15 dakika önceden başlayıp maçtan sonraki 24 saate kadar Yoklama bölümünde rezervasyon sahibini ve kabul edilen takım oyuncularını "Geldi" veya "Gelmedi" olarak işaretler. Son 30 günde iki kez gelmeyen öğrencinin yeni rezervasyon ve başvuruları, eski kaydın üzerinden 30 gün geçene kadar duraklatılır. Mevcut rezervasyonlar ve para hareketleri etkilenmez. Görevli işareti düzeltince duraklatma hemen kalkar. Öğrenci durumu Rezervasyonlar sekmesinde görür.
- Fırsat operatörü olan görevliler panelin üstünde operasyon durumunu görür. Zamanlanmış mutabakat durursa, başlangıcı geçmiş ilan kapanmazsa, boş saat bildirimleri gönderilemezse veya cüzdan defterinde tutarsızlık oluşursa panel uyarı gösterir.
- Arka uç, kapalı pilotun yazma işlemlerini tek işlem kilidiyle sıralar. Böylece kontenjan, bakiye ve iptal birbiriyle yarıştığında tutarlı kalır. Pilot yükü arttığında kilit kapsamı performans ölçümlerine göre yeniden ele alınabilir.

## Kontrol ve dağıtım

```sh
npm run typecheck
npm run campus:test
npm run db:test
npm run db:test-api
npm run test:slot-alerts
npm run build -w @zemin/staff
cd apps/mobile
npx expo export --platform all
```

Tarayıcı testleri için Expo web önizlemesini (`npm run mobile -- --web`) ve görevli panelini (`npm run staff -- --hostname 127.0.0.1`) açık tutun. Ardından `npm run test:student-discovery` ve `npm run test:staff-web` çalıştırın. Görevli testi kendi geçici tesisini oluşturur ve sonunda siler.

GitHub Actions, her gönderimde typecheck, kampüs, bildirim ve veritabanı testlerini PostgreSQL 17 ile, panel derlemesini de ayrıca çalıştırır.

HTTP testi yerel test hesapları, Mailpit ve Supabase API üzerinden çalışır. Test sonunda bakiyeler iade edilir ve test saati kapatılır.

Veritabanı testi geçici bir yerel veritabanı kullanır. Eşzamanlı rezervasyon ve kontenjanı, yetkileri, iade ve mutabakatı kontrol eder. Supabase dışında yerel PostgreSQL kullanılıyorsa `PILOT_DB_URL` ile geçici veritabanı açma yetkisi olan yerel bağlantı verilebilir.

Davetli pilot için ayrı bir Supabase projesine migration’ları uygulayın. Kayıt açmayı kapalı tutun ve Magic Link e-posta şablonunda `{{ .Token }}` kullanın ve mobil giriş için e-posta kodunu 6 hane olarak ayarlayın. Yetkili operatör Auth yönetiminden e-posta hesabını oluşturur, UUID ile `pilot.profiles` kaydını ekler ve görevliye `pilot.staff_facilities` üzerinden tesis atar. Test öğrencisine `initial_credit` cüzdan hareketiyle pilot bakiyesi tanımlanır. Pilot projesinde tesis ve saat verileri yönetim yetkisiyle ayrı oluşturulur. `db:seed` yalnızca yerel ortamı kabul eder. Panel ve mobil uygulamanın `.env.example` dosyaları gerekli istemci ayarlarını gösterir.

Dahili mobil dağıtım için ekip Expo projesini kendi hesabına bağlar, iOS imzalama ve Android dağıtım bilgilerini tanımlar, ardından `apps/mobile` dizininden `eas build --profile preview --platform all` çalıştırır. Pilot veritabanının günlüklerinde hata türü ve zaman bilgisi izlenir. Oturum belirteci veya e-posta adresi uygulama günlüklerine yazılmaz.

### Kampüs fırsatları

Fırsatlar sekmesi giriş yapmadan kullanılabilir. Aktif anlaşmalı işletmeler sekmede ve harita katmanında görünür. Yayımlanmış kampanyalar başlangıç ve bitiş tarihleri arasında listelenir. Öğrenci, kampanyanın koşullarını ve varsa işletmede göstereceği kodu açabilir.

- Fırsat yönetimi için görevli hesabı ayrıca `pilot.offer_operators` tablosuna kimliğiyle eklenir. Tesis görevlisi olmak tek başına bu yetkiyi vermez.
- Görevli panelinde işletmeyi görünür yapın, adresini ve koordinatını girin. Kampanyanın kullanım koşullarını, yayın tarihlerini ve gerekiyorsa kodunu ekleyin.
- Anlaşma kapsamında haricen tahsil edilen ücretin tutarı ve benzersiz ödeme referansı görevli paneline kaydedilir. Kayıt belirtilen süre boyunca kampanyayı listede öne alır ve haritada **Sponsorlu** olarak işaretler. İşletme ödeme bilgileri yönetim panelinde kalır. Sponsorluğu durdurmak görünürlüğü kapatır.
- `npm run db:seed` yalnızca yerel ortama örnek işletmeler, kampanyalar ve sponsorluk kaydı ekler. Çalışan yerel Supabase ortamında veri modelini ve görünürlük kurallarını `npm run db:test` ile sınayın.

#### Kasada tek kullanımlık kod

Yetkili yönetici, davetli bir `staff` hesabını yalnızca çalıştığı işletme için `pilot.business_cashiers (business, member)` tablosuna ekler. Bu atama tesis ve kampanya yönetimi izni vermez. Kampanya yöneticisi ilgili kampanyada **Kasada doğrulamayı aç** seçeneğini kullanır.

Öğrenci oturumuyla alınan kod en fazla 10 dakika geçerlidir. Süresi dolan ve kullanılmamış kod yenilenebilir. Başarılı kasa onayından sonra aynı öğrenci aynı kampanyada yeni kod alamaz. Tüm cihazlarda geçerli kullanım kararı Supabase tarafından verilir.

Yerel demoda `ogrenci1@example.com` ile örnek büfenin kampanyasında kod alınabilir, `kasa@example.com` ile görevli web panelinde onaylanabilir. Test giriş kodları yerel Mailpit kutusuna gelir.

#### Kampanya raporu

Kasiyer panelinde seçili işletmenin, fırsat yönetiminde ise yetkili işletmelerin kampanya raporu açılabilir. Açma ve haritaya geçme sayıları kampanya başına oturum açmış tekil öğrencileri içerir ve rapor özelliği devreye girdikten itibaren birikir. Kasada kullanım sayısı onaylanmış kodlardan hesaplanır. Raporda öğrenci kimlikleri, e-posta adresleri ve kodlar gösterilmez.

Öğrenciler aktif kampanyaları hesaplarına kaydedip **Kaydettiklerim** bölümünde açabilir. İşletme raporundaki **Kaydeden** sayısı, kampanyayı en az bir kez kaydeden tekil öğrencileri kapsar.

Kaydedilen fırsatlarda öğrenci mobil cihazında yerel bildirim kurabilir. Hatırlatma uygun süre varsa bitişten 24 saat önce, daha kısa sürede 1 saat veya 10 dakika önce planlanır. Bildirim tercihi cihazda tutulur. Web sürümünde aynı tarih için takvim dosyası indirilir ve kullanıcının takviminden açılır.

### Takım ilanlarında hazır mesajlar

İlan sahibi ve başvuran, bekleyen veya kabul edilmiş bir başvuru üzerinden **Hazır mesaj** ekranını açabilir. Hazır metinler buluşma saati önermeyi, varış saatini bildirmeyi veya kısa durum mesajı göndermeyi destekler. Saatli mesajlarda aday saatler, etkinlikten önceki iki saat içinde 15 dakikalık aralıklarla ve İstanbul saatiyle gösterilir.

Gelen mesajlar **Kampüs Ağı → Mesajlar** bölümüne düşer. Konuşmalar ilgili iki öğrenciye açıktır. Etkinlik başladığında veya başvuru kapandığında önceki mesajlar okunabilir, yeni mesaj gönderimi kapanır.

### Boş saat bildirimleri ve spor tercihleri

Tesis ekranında başkasına ait dolu bir saatteki zil, o saati öğrenci hesabına ekler. Rezervasyon iptal olduğunda takipçilere uygulama içi kayıt açılır. Bildirime dokunmak tesis, gün ve saati seçer. O zamana kadar saat yeniden dolmuşsa öğrenci güncel durumu görür ve tekrar takip edebilir. Kampüs Ağı, Keşfet bölümünde seçilen sporların ilanlarını önce gösterir ve her grupta tarihe göre sıralar.

Uygulama içi bildirimler yerel Supabase ile çalışır. Uygulama kapalıyken cihaz bildirimi göndermek için Expo proje kimliği ve iOS/Android push kimlik bilgileriyle bir native build hazırlayın. Mobil ortamda `EXPO_PUBLIC_EAS_PROJECT_ID` veya bağlı EAS projesinin kimliği bulunmalı. Öğrenci **Boş saat bildirimleri** bölümünden cihaz bildirimini açar.

- `slot-alerts` Edge Function’ı deploy edin. `SLOT_ALERT_DISPATCH_SECRET` değerini Edge Function secret olarak ayarlayın. Expo gelişmiş push güvenliği etkinse `EXPO_ACCESS_TOKEN` değerini de secret olarak ekleyin.
- Özel zamanlayıcıdan her dakika `POST /functions/v1/slot-alerts` çağrısı yapın. İstekte Vault veya zamanlayıcının secret deposundan gelen `x-slot-dispatch-secret` başlığı olsun. Fonksiyon gönderim biletlerini ve teslimat fişlerini işler, geçici hatalarda yeniden dener. Kimlik bilgilerini koda eklemeyin.
- `npm run db:test` takip, iptal, tekrar takip ve erişim kurallarını sınar. `npm run test:slot-alerts` gönderim ve teslimat fişi mantığını Expo’ya bağlanmadan sınar.
- Yerel Supabase, demo hesapları ve Expo web sunucusu hazırken `npx playwright install chromium` ve ardından `npm run test:student-discovery` ile tarayıcı testini çalıştırın. Test kendine ait örnek kayıt oluşturur ve bitince temizler.
