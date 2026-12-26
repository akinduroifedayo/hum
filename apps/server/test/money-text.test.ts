import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countsWereSent, namesMoney, withoutMoney } from "../src/money-text.ts";

describe("typed text without its figures or money", () => {
  for (const [typed, kept] of [
    // A bare number can't be told from an amount.
    ["Belt replaced 420", "Belt replaced"],
    ["belt was 420", "belt"],
    ["Belt set us back 420", "Belt set us back"],
    ["Belt replaced @ 45", "Belt replaced"],
    ["belt 1.2k", "belt"],
    ["Bearing 6208", "Bearing"],
    ["Belt replaced for about 420", "Belt replaced"],
    ["420 for the belt", "the belt"],
    ["2 × Shaft seal", "Shaft seal"],
    ["Belt replaced ٤٢٠", "Belt replaced"],
    ["Belt replaced ४२०", "Belt replaced"],
    ["Belt replaced ４２０", "Belt replaced"],
    ["Belt replaced ④½²", "Belt replaced"],
    ["Replaced with 2 new belts", "Replaced with new belts"],
    ["Bearing no. 6208 worn in", "Bearing worn in"],
    ["belt,420", "belt"],
    ["Guide 45 x420 bent", "Guide bent"],
    ["6208", null],
    ["  ", null],
    // Money takes its whole clause.
    ["Belt 420 plus VAT", null],
    ["Drive belt B-52, 85 USD", "Drive belt B-52"],
    ["Drive belt B-52 85 USD", null],
    ["Belt replaced 420 kr", null],
    ["Belt replaced RON 420", null],
    ["Belt replaced R 420", null],
    ["replaced belt, $420", "replaced belt"],
    ["Replaced belt for $420", null],
    ["Belt replaced. Vendor paid four hundred", "Belt replaced"],
    ["Belt replaced, 1 200,50 €", "Belt replaced"],
    ["Correa cambiada, costó cuatrocientos", "Correa cambiada"],
    ["Pasek wymieniony, 420 zł", "Pasek wymieniony"],
    ["Belt replaced, forty bucks", "Belt replaced"],
    // So does a labour rate.
    ["Belt replaced, labour rate forty-five an hour", "Belt replaced"],
    ["hourly rate 45", null],
    ["Fitted seal, charged at forty-five per hour", "Fitted seal"],
    ["Fitter 45/h", null],
    ["Fitter 45 p/h", null],
    ["Fitter fifteen an hour", null],
    ["Fitted seal, time and a half", "Fitted seal"],
    ["Belt replaced, call-out rate", "Belt replaced"],
    ["rate forty-five", null],
    ["rate of 45", null],
    ["Torqued to 45 Nm at labour rate", null],
    ["Correa cambiada, tarifa por hora", "Correa cambiada"],
    ["Correa cambiada, cuarenta y cinco la hora", "Correa cambiada"],
    ["Courroie changée, taux horaire", "Courroie changée"],
    ["Courroie changée, quarante-cinq de l’heure", "Courroie changée"],
    ["Riemen ersetzt, Stundensatz", "Riemen ersetzt"],
    ["Riemen ersetzt, fünfundvierzig pro Stunde", "Riemen ersetzt"],
    ["Correia trocada, taxa horária", "Correia trocada"],
    ["Correia trocada, quarenta e cinco por hora", "Correia trocada"],
    ["Cinghia sostituita, tariffa oraria", "Cinghia sostituita"],
    ["Cinghia sostituita, quarantacinque all’ora", "Cinghia sostituita"],
    ["Riem vervangen, uurtarief", "Riem vervangen"],
    ["Riem vervangen, vijfenveertig per uur", "Riem vervangen"],
    ["Pasek wymieniony, stawka godzinowa", "Pasek wymieniony"],
    ["Pasek wymieniony, czterdzieści pięć za godzinę", "Pasek wymieniony"],
    // An amount in words goes, and the diagnosis stays.
    ["four hundred and twenty for the belt", "the belt"],
    ["forty-five for the belt", "the belt"],
    ["Belt was a grand", "Belt"],
    ["Belt was two grand", "Belt"],
    ["Belt was 2 grand", "Belt"],
    ["Belt was fifteen hundred", "Belt"],
    ["Belt was forty-five k", "Belt"],
    ["Belt was four twenty", "Belt"],
    ["Correa cambiada por cuarenta y cinco", "Correa cambiada"],
    ["Courroie changée pour quatre cent vingt", "Courroie changée"],
    ["Courroie changée pour quatre-vingt-dix", "Courroie changée"],
    ["Riemen ersetzt für fünfundvierzig", "Riemen ersetzt"],
    ["Riemen ersetzt, vierhundert", "Riemen ersetzt"],
    ["Correia trocada por duzentos e trinta", "Correia trocada"],
    ["Cinghia sostituita per quattrocentoventi", "Cinghia sostituita"],
    ["Riem vervangen voor vijfenveertig", "Riem vervangen"],
    ["Pasek wymieniony za czterdzieści pięć", "Pasek wymieniony"],
    ["Pasek wymieniony za piecdziesiat", "Pasek wymieniony"],
    // A small number that counts nothing named can't be told from an amount.
    ["fifteen for the belt", null],
    ["Belt worn, fifteen for the belt", "Belt worn"],
    ["The belt came to fifteen", null],
    ["Correa gastada, once por la correa", "Correa gastada"],
    ["Roulement usé, neuf pour la courroie", "Roulement usé"],
    ["Cinghia usurata, due per la cinghia", "Cinghia usurata"],
    ["Vendor invoiced us, fifteen for the belt", null],
    ["Belt worn. Fifteen for the belt, plus VAT", "Belt worn"],
    ["Belt worn, vendor paid: it was fifteen", "Belt worn"],
    ["Vendor invoiced us, fifteen bolts sheared", "fifteen bolts sheared"],
    [
      "Vendor invoiced us, belt B-52 torqued to 45 Nm",
      "belt B-52 torqued to 45 Nm",
    ],
    ["Correa gastada, factura: quince por la correa", "Correa gastada"],
    ["Courroie usée, facture : quinze pour la courroie", "Courroie usée"],
    [
      "Riemen verschlissen, Rechnung: zwölf für den Riemen",
      "Riemen verschlissen",
    ],
    [
      "Correia gasta, fatura: doze pela peça, treze por correia",
      "Correia gasta",
    ],
    ["Cinghia usurata, fattura: dodici per la cinghia", "Cinghia usurata"],
    ["Riem versleten, factuur: twaalf voor de riem", "Riem versleten"],
    ["Pasek zużyty, faktura: dwanaście za pasek", "Pasek zużyty"],
    // Neither a measurement nor a letter-led identifier can be an amount.
    [
      "Bolts torqued to 45 Nm, gap set to 0.25 mm",
      "Bolts torqued to 45 Nm, gap set to 0.25 mm",
    ],
    ["Motor at 1,420 rpm and 80 °C", "Motor at 1,420 rpm and 80 °C"],
    ["6 bar at the pump, coil 24V", "6 bar at the pump, coil 24V"],
    ["Shimmed 0.25 mm each side", "Shimmed 0.25 mm each side"],
    ["Flow rate 45 l/min", "Flow rate 45 l/min"],
    ["Conveyor C-14, belt B-52 420", "Conveyor C-14, belt B-52"],
    ["Motor at 1 420 rpm", "Motor"],
    ["Fitted 2 to 3 shims @ 45 m", "Fitted shims"],
    ["Ran 45 h, 45 c, 45 a, 45 in", "Ran"],
    ["Belt 420.50 mm.50", "Belt"],
    ["Belt USD-420", null],
    ["Belt EUR-420", null],
    ["Belt R-420", "Belt"],
    ["Belt Rs-420", "Belt"],
    ["Belt RS-420", "Belt"],
    ["Belt kr-420", "Belt"],
    ["Belt XOF-420", "Belt"],
    ["BELT-420", null],
    ["Belt FOR-420", "Belt"],
    ["Belt B-420.50", "Belt"],
    ["Belt 420\nV-belt worn", "Belt, V-belt worn"],
    ["Fitted 45 V-belts", "Fitted V-belts"],
    ["Fitter 45 per man-hour", null],
    ["Belt $B-420", null],
    ["Belt was 420 B-52", "Belt was B-52"],
    // Words such as each count only beside a number.
    ["Belt replaced @45 each", null],
    ["Belt total 420", null],
    ["Belt total of forty-five", null],
    ["Belts, two each", "Belts"],
    ["Belt 45 ea", null],
  ] as const)
    it(`${JSON.stringify(typed)} is sent as ${JSON.stringify(kept)}`, () => {
      assert.equal(withoutMoney(typed), kept);
    });

  for (const typed of [
    "Flow rate low",
    "Took an hour",
    "Checked hourly",
    "Cleaned each roller",
    "Total seizure of the pump",
    "Replaced two bolts, three times",
    "Similar noise from the ventilation",
    "Refrigerant charge low",
    "Fifteen bolts sheared",
    "Failed due to a worn belt",
    "Tightened once",
    "Roulement remplacé par un neuf",
    "Fitted a new one for the drive",
    "Fifteen bolts sheared, torqued to 45 Nm on belt B-52",
    "Controllare il mio motore",
  ])
    it(`${JSON.stringify(typed)} is sent as typed`, () => {
      assert.equal(withoutMoney(typed), typed);
    });

  for (const [language, amounts] of Object.entries({
    en: ["one million for the line", "two billion", "3 millions"],
    es: ["un millón por la línea", "dos millones", "un billón"],
    fr: ["un million pour la ligne", "deux millions", "un milliard"],
    de: ["eine Million für den Antrieb", "zweimillionen", "zwei Milliarden"],
    pt: ["um milhão pela linha", "dois milhões", "um bilhão", "um bilião"],
    it: ["un milione per la linea", "due milioni", "due miliardi"],
    nl: ["een miljoen voor de lijn", "tweemiljoen", "een miljard"],
    pl: ["milion za linię", "pięć milionów", "dwa miliardy", "2 mln"],
  }))
    it(`takes out a million or more, and refuses it in an answer (${language})`, () => {
      for (const amount of amounts) {
        assert.equal(withoutMoney(`Belt worn, ${amount}`), "Belt worn", amount);
        assert.ok(namesMoney(`Belt worn, ${amount}.`), amount);
      }
    });

  it("can't be slowed down by 20,000 characters", () => {
    for (const part of [
      "a",
      " ",
      "1",
      "-",
      "for ",
      "for  ",
      "one ",
      "forty ",
      "4 ",
      "@ ",
      "4 for ",
      "rate of ",
      "each ",
      "B-5 ",
      "4 mm ",
      "1,",
      "cento",
      "hundert",
      "million",
      "fifteen for ",
      "VAT, two ",
      "USD ",
      "a grand ",
      "\uE001",
    ])
      for (const typed of [
        part.repeat(20_000 / part.length),
        `4 ${part.repeat(20_000 / part.length)}x`,
      ]) {
        const from = process.cpuUsage();
        withoutMoney(typed);
        namesMoney(typed);
        const took = process.cpuUsage(from).user / 1000;
        assert.ok(took < 200, `${JSON.stringify(part)} took ${took} ms`);
      }
  });

  it("can't be handed a figure as one it kept itself", () => {
    assert.equal(withoutMoney("Belt \uE004\uE002\uE000"), "Belt");
  });

  it("leaves words without either alone", () => {
    const typed = "V-belt worn; pulley (drive end) out of line.";
    assert.equal(withoutMoney(typed), typed);
  });

  it("turns a control character into a break, so its escape sends no digit", () => {
    assert.doesNotMatch(
      JSON.stringify(withoutMoney("Worn\u0001belt")),
      /\p{N}/u,
    );
  });

  it("knows an answer that names money, in figures or in words", () => {
    for (const answer of [
      "The belt was replaced for 420 USD.",
      "It cost a lot each time.",
      "About four hundred in all.",
      "About forty-five in all.",
      "Labour rate as before.",
      "The belt came to fifteen.",
      "The belt came to fifteen, as before.",
      "Worn belt, fifteen for the belt.",
      "Quince por la correa.",
      "Quinze pour la courroie.",
      "Zwölf für den Riemen.",
      "Treze por correia.",
      "Doze pela peça.",
      "Dodici per la cinghia.",
      "Twaalf voor de riem.",
      "Dwanaście za pasek.",
    ])
      assert.ok(namesMoney(answer), answer);
    for (const answer of [
      "Worn belt all three times; the fixes took 40, 45 and 50 min.",
      "Worn belt each time, three times in total.",
      "Fifteen bolts sheared; a new one for the drive fixed it.",
      "Belt B-52 torqued to 45 Nm.",
      "A worn belt once, then two bolts due to wear.",
    ])
      assert.ok(!namesMoney(answer), answer);
  });

  it("knows a small number in an answer that wasn't sent", () => {
    const fix =
      '{"remedy":"Fifteen bolts sheared","parts":[{"name":"Belt","quantity":3}]}';
    const plain = '{"remedy":"Belt replaced","parts":[]}';
    for (const [answer, sent] of [
      ["The belt came to fifteen overall.", [plain, plain, plain]],
      ["La correa salió por quince pesetas.", [plain]],
      ["Dodici in tutto.", [plain, plain]],
      ["Worn belt three times.", [plain, plain]],
      ["Two bolts sheared.", [plain]],
    ] as const)
      assert.ok(!countsWereSent(answer, sent), answer);
    for (const [answer, sent] of [
      ["Fifteen bolts sheared.", [fix]],
      ["Three belts fitted.", [fix]],
      ["Worn belt three times, two bolts sheared.", [plain, plain, plain]],
      ["Tres veces la correa.", [plain, plain, plain]],
      ["Dwa razy pasek.", [plain, plain]],
      ["Failed once due to wear; a new one for the drive.", [plain]],
      ["Belt B-52 torqued to 45 Nm.", [plain]],
    ] as const)
      assert.ok(countsWereSent(answer, sent), answer);
  });
});
