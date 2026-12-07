---
title: Senaryo öğeleri
summary: Bir senaryonun yapı taşları ve yazarken bunlar arasında geçiş yapmanızı sağlayan tuşlar.
category: Senaryo yazımı
order: 310
---

Bir senaryodaki her satır bir **öğedir**: bir sahne başlığı, eylem, karakter adı ve benzeri. Scenarly her birini sizin için otomatik olarak biçimlendirir; siz yalnızca satırın ne olduğunu seçer ve yazarsınız.

## Öğeler

| Öğe | Kullanım amacı | Kısayol |
| --- | --- | --- |
| **Sahne Başlığı** | Bir sahnenin nerede ve ne zaman geçtiği: `INT. MUTFAK - GECE` | Alt+S (Mac'te Option+S) |
| **Eylem** | Gördüğümüz ve duyduğumuz şeyler | ⌘2 / Ctrl+2 |
| **Karakter** | Konuşan kişinin adı | ⌘3 / Ctrl+3 |
| **Diyalog** | Söylediği sözler | ⌘4 / Ctrl+4 |
| **Parantez İçi** | Diyalog içinde kısa bir yönlendirme: `(fısıldayarak)` | ⌘5 / Ctrl+5 |
| **Geçiş** | Sahneler arasında bir geçiş: `KESME:` | ⌘6 / Ctrl+6 |
| **Bölüm** | Senaryonuzu perdelere veya sekanslara ayırmak için bir başlık | ⌘7 / Ctrl+7 |
| **Not** | Kendinize not. Dışa aktarırken notları dahil etmeyi seçmediğiniz sürece dışarıda bırakılır. | ⌘8 / Ctrl+8 |

Herhangi bir kısayolu değiştirebilirsiniz. Bkz. [Klavye kısayollarını özelleştirin](/help/keyboard-shortcuts).

Geçerli satırın öğesini değiştirmek için bir kısayol kullanın veya üst çubuktaki **öğe menüsünden** birini seçin (telefonda veya tablette, klavyenin üzerindeki biçimlendirme araç çubuğundan).

## Enter ve Tab

Bir satırın sonundayken **Enter** tuşuna basmak, büyük olasılıkla sıradaki ihtiyacınız olacak öğeyi başlatır:

| Şundan sonra | Enter şunu başlatır |
| --- | --- |
| Karakter | Diyalog |
| Parantez İçi | Diyalog |
| Diğer tüm öğeler | Eylem |

**Diyaloğun ortasında** Enter'a basmak diyaloğu iki repliğe böler ve ikisinin arasına bir kesinti girebilmesi için ikinci repliğin üzerine karakterin adını tekrar ekler.

**Tab** tuşu, geçerli satırı ilişkili öğeler arasında değiştirir:

| Şu öğedeyken | Tab şuna dönüştürür |
| --- | --- |
| Eylem | Karakter |
| Karakter | Eylem |
| Diyalog | Parantez İçi |
| Parantez İçi | Diyalog |

## Scenarly'nin yazdığınızı tanımasına izin verin

- **Sahne başlıkları**: bir Eylem satırında `INT.` veya `EXT.` yazıp boşluk bırakın; satır Sahne Başlığı olur.
- **Karakter adları**: bir Eylem satırında büyük harflerle bir ad yazıp boşluk bırakın (`MARIA `); satır Karakter olur.
- **Öneriler**: bir Karakter satırında Scenarly senaryonuzda zaten bulunan adları önerir. Bir sahne başlığında `INT.` veya `EXT.` yazdıktan sonra daha önce kullandığınız mekânları önerir.

## Fountain kısayolları

Fountain biçimini biliyorsanız ön ekleri burada da çalışır. Satırın başına birini yazın:

| Yazın | Elde edeceğiniz |
| --- | --- |
| `.` | Sahne Başlığı |
| `@` | Karakter |
| `!` | Eylem |
| `>` | Geçiş |
| `#` | Bölüm |
| `[[` | Not |

Satır değiştikten sonra ön ekin kendisi otomatik olarak silinir.

## Çift diyalog

İki karakterin aynı anda, yan yana konuşmasını sağlamak için iki repliği alt alta yazın. Ardından **ilk** karakterin adına sağ tıklayın ve **Çift diyalog yap** seçeneğini seçin.
