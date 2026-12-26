import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  plainLine,
  withoutMoney as withoutMoneyIn,
} from "../src/money-text.ts";

const withoutMoney = (typed: string) => withoutMoneyIn(plainLine(typed));

describe("typed text without a clause that may name money", () => {
  for (const [typed, kept] of [
    // A bare number can't be told from an amount, so its clause goes whole:
    // `Bearing` would claim less than was written, and match any other bearing.
    ["Belt replaced 420", null],
    ["belt was 420", null],
    ["Belt set us back 420", null],
    ["Belt replaced @ 45", null],
    ["belt 1.2k", null],
    ["Bearing 6208", null],
    ["Belt replaced for about 420", null],
    ["420 for the belt", null],
    ["2 × Shaft seal", null],
    ["Belt replaced ٤٢٠", null],
    ["Belt replaced ४२०", null],
    ["Belt replaced ４２０", null],
    ["Belt replaced ④½²", null],
    ["Replaced with 2 new belts", null],
    ["Bearing no. 6208 worn in", null],
    ["belt,420", "belt"],
    ["Guide 45 x420 bent", null],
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
    // So does an amount in words.
    ["four hundred and twenty for the belt", null],
    ["forty-five for the belt", null],
    ["Belt was a grand", null],
    ["Belt was two grand", null],
    ["Belt was 2 grand", null],
    ["Belt was fifteen hundred", null],
    ["Belt was forty-five k", null],
    ["Belt was four twenty", null],
    ["Correa cambiada por cuarenta y cinco", null],
    ["Courroie changée pour quatre cent vingt", null],
    ["Courroie changée pour quatre-vingt-dix", null],
    ["Riemen ersetzt für fünfundvierzig", null],
    ["Riemen ersetzt, vierhundert", "Riemen ersetzt"],
    ["Correia trocada por duzentos e trinta", null],
    ["Cinghia sostituita per quattrocentoventi", null],
    ["Riem vervangen voor vijfenveertig", null],
    ["Pasek wymieniony za czterdzieści pięć", null],
    ["Pasek wymieniony za piecdziesiat", null],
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
    ["Vendor invoiced us, fifteen bolts sheared", null],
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
    // Every currency's own name, one to three of it too.
    ["The belt was fifteen rand.", null],
    ["Belt worn, two rand for it", "Belt worn"],
    ["Belt worn, one rand", "Belt worn"],
    ["Belt worn, fifteen\nrand", "Belt worn"],
    ["Correa gastada, dos rands", "Correa gastada"],
    ["Courroie usée, trois roubles", "Courroie usée"],
    ["Riemen verschlissen, zwei Rupien", "Riemen verschlissen"],
    ["Correia gasta, três coroas", "Correia gasta"],
    ["Cinghia usurata, due corone", "Cinghia usurata"],
    ["Riem versleten, twee kronen", "Riem versleten"],
    ["Pasek zużyty, dwa ruble", "Pasek zużyty"],
    // Neither a measurement nor a letter-led identifier can be an amount.
    [
      "Bolts torqued to 45 Nm, gap set to 0.25 mm",
      "Bolts torqued to 45 Nm, gap set to 0.25 mm",
    ],
    ["Motor at 1,420 rpm and 80 °C", "Motor at 1,420 rpm and 80 °C"],
    ["6 bar at the pump, coil 24V", "6 bar at the pump, coil 24V"],
    ["Shimmed 0.25 mm each side", "Shimmed 0.25 mm each side"],
    ["Flow rate 45 l/min", "Flow rate 45 l/min"],
    ["Conveyor C-14, belt B-52 420", "Conveyor C-14"],
    ["Motor at 1 420 rpm", null],
    ["Fitted 2 to 3 shims @ 45 m", null],
    ["Ran 45 h, 45 c, 45 a, 45 in", null],
    ["Belt 420.50 mm.50", null],
    ["Belt USD-420", null],
    ["Belt EUR-420", null],
    ["Belt R-420", null],
    ["Belt Rs-420", null],
    ["Belt RS-420", null],
    ["Belt kr-420", null],
    ["Belt XOF-420", null],
    ["BELT-420", null],
    ["Belt FOR-420", null],
    ["Belt B-420.50", null],
    ["Belt 420\nV-belt worn", null],
    ["Fitted 45 V-belts", null],
    ["Fitter 45 per man-hour", null],
    ["Belt $B-420", null],
    ["Belt was 420 B-52", null],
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
    "Failed due to a worn belt",
    "Fitted a new one for the drive",
    "Two bolts sheared, torqued to 45 Nm on belt B-52",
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
    it(`takes out a million or more (${language})`, () => {
      for (const amount of amounts) {
        assert.equal(withoutMoney(`Belt worn, ${amount}`), "Belt worn", amount);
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

  it("puts typed text on one line, with nothing that can't be seen", () => {
    assert.equal(
      plainLine("\u202eWorn\u0001belt\r\n on\u200b\u00a0 \uff24rive\ue004 "),
      "Worn belt on Drive",
    );
  });
});
