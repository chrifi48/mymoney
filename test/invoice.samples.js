'use strict';
// FAKE documents (invented names, numbers and amounts) written the way an OCR would return them. Used by the tests only.
module.exports = {
  marjane_fr: `MARJANE HYPERMARCHE
Bd Zerktouni - Casablanca
Tel : 05 22 00 00 00
ICE : 001234567000089
Ticket de caisse N° 004512
Date : 22/12/2026 18:42
LAIT 1L           2 x 7,50     15,00
PAIN COMPLET                    6,00
YAOURT NATURE                  12,90
HUILE OLIVE 1L                 79,00
SOUS-TOTAL                    112,90
TVA 20%                        18,82
TOTAL TTC                     112,90
ESPECES                       120,00
RENDU                           7,10
Merci de votre visite`,
  lydec_bill: `LYDEC
Facture d'électricité et d'eau
Référence client : 12345678
N° de facture : F2026-120456
Période de consommation : du 01/11/2026 au 30/11/2026
Date de facture : 05/12/2026
Consommation électricité : 215 kWh
Montant HT                    352,10
TVA 14%                        49,29
Net à payer                   401,39 DH
Date limite de paiement : 31/12/2026`,
  inwi_bill: `inwi
Facture mobile & fibre
N° contrat : 987654321
Date d'émission 02 déc. 2026
Forfait Fibre 100 Mbps         299,00
TVA 20%                         49,83
Montant à payer               299,00 MAD
Echéance : 20/12/2026`,
  ar_receipt: `سوبر ماركت الأمل
تذكرة الصندوق
التاريخ : 22/12/2026
حليب 2 × ٧٫٥٠   ١٥٫٠٠
خبز   ٦٫٠٠
المجموع  ٢١٫٠٠ درهم
نقدا`,
  en_invoice: `ACME TRADING SARL
INVOICE No: INV-2026-0087
Date: 15/11/2026
Bill to: Client Test
Consulting services            1 000,00
Total HT                       1 000,00
VAT 20%                          200,00
TOTAL TTC                      1 200,00 MAD
Payment by bank transfer`,
  pharmacie: `PHARMACIE AL AMANE
Dr Test Fake
22-12-26
DOLIPRANE 1G                   18,50
VITAMINE C                     32,00
TOTAL                          50,50 DH
Carte bancaire`,
  junk: `xx ;; ~~
l1 l1 ||
 ... 
a b`,
  afriquia_fuel: `AFRIQUIA SMDC
STATION AFRIQUIA CENTRE
Le 18/12/2026
GASOIL 35,2 L
MONTANT 400,00 MAD
Paiement CB`,
  month_names_ar: `شركة الكهرباء
فاتورة الكهرباء
رقم العقد : 55512345
تاريخ الاستحقاق : 15/01/2027
المبلغ الواجب أداؤه : ٣٤٥٫٦٠ درهم`,
};
