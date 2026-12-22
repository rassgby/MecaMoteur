/** Contenu pédagogique : pièces, fiches et parcours guidé. Les valeurs chiffrées sont des ordres de grandeur. */
import type { PartDef, StepDef } from "../../../core/types.ts";

const four = [0, 1, 2, 3];
const FRONT: [number, number, number] = [0, 0, -90]; // posé à plat, face distribution vers le haut
const REAR: [number, number, number] = [0, 0, 90];

export const parts: PartDef[] = [
  {
    id: "bloc", name: "Bloc-cylindres", after: [], axis: [0, 1, 0], travel: 0, explode: [0, 0, 0], fixed: true, shell: true,
    sheet: {
      role: "Structure du moteur. Il porte le vilebrequin et guide les quatre pistons dans leurs chemises. L'huile et l'eau de refroidissement circulent dans ses parois.",
      material: "Fonte grise à graphite lamellaire",
      data: [["Alésage", "78 mm"], ["Course", "82 mm"], ["Cylindrée", "1 567 cm³"], ["Entraxe des cylindres", "86 mm"]],
      tip: "Avant remontage, on contrôle la planéité du plan de joint à la règle et aux cales : 0,05 mm maximum en général.",
    },
  },
  {
    id: "courroieAcc", name: "Courroie d'accessoires", after: [], axis: [-1, 0, 0], travel: 45, explode: [-320, -80, 0], rest: FRONT,
    sheet: {
      role: "Transmet la rotation du vilebrequin à l'alternateur par ses nervures en V.",
      material: "Caoutchouc EPDM, cordes en polyester",
      data: [["Type", "Multi-V, 5 nervures"], ["Remplacement", "Tous les 100 000 km environ"]],
      tip: "Repérez son sens de rotation avant la dépose si elle doit être réutilisée.",
    },
  },
  {
    id: "alternateur", name: "Alternateur", after: ["courroieAcc"], axis: [0, 0, -1], travel: 60, explode: [-40, -60, -220], front: true,
    sheet: {
      role: "Produit le courant électrique du véhicule et recharge la batterie quand le moteur tourne.",
      material: "Carters en aluminium, bobinages en cuivre",
      data: [["Tension régulée", "14,2 V environ"], ["Intensité", "90 à 120 A"], ["Vitesse", "2,4 fois celle du moteur"]],
      tip: "Toujours débrancher la batterie avant d'y toucher : sa borne B+ est reliée directement à elle.",
    },
  },
  {
    id: "damper", name: "Poulie de vilebrequin (damper)", after: ["courroieAcc"], axis: [-1, 0, 0], travel: 50, explode: [-250, -80, 0], rest: FRONT,
    sheet: {
      role: "Entraîne la courroie d'accessoires. Son anneau de caoutchouc amortit les vibrations de torsion du vilebrequin.",
      material: "Acier et caoutchouc vulcanisé",
      data: [["Diamètre", "132 mm"], ["Rainures", "5"]],
      tip: "Un anneau en caoutchouc fissuré impose le remplacement : la poulie peut se désolidariser en marche.",
    },
  },
  {
    id: "bobines", name: "Rampe de bobines d'allumage", after: [], axis: [0, 1, 0], travel: 100, explode: [0, 680, 0], rest: [180, 0, 0],
    sheet: {
      role: "Transforme les 12 V de la batterie en plus de 25 000 V et les envoie à chaque bougie, sans câble haute tension.",
      material: "Bobinages en cuivre noyés dans la résine",
      data: [["Tension de sortie", "25 à 35 kV"], ["Ordre d'allumage", "1 - 3 - 4 - 2"]],
      tip: "Tirez bien droit, dans l'axe des puits, pour ne pas déchirer les manchons.",
    },
  },
  ...four.map((i): PartDef => ({
    id: `bougie${i + 1}`, name: "Bougie d'allumage", parent: "culasse", after: ["bobines"], inside: ["bobines"], axis: [0, 1, 0], travel: 110,
    explode: [0, 310, 0], rest: [90, 0, 0], swapGroup: "bougie",
    sheet: {
      role: "Fait jaillir l'étincelle qui enflamme le mélange air-essence en fin de compression.",
      material: "Culot en acier, isolant en céramique d'alumine",
      data: [["Écartement des électrodes", "0,8 à 1,1 mm"], ["Filetage", "M14 × 1,25"], ["Couple", "20 à 25 N·m"]],
      tip: "Sa couleur renseigne sur la combustion : brun clair, tout va bien ; noir sec, mélange trop riche ; noir gras, le moteur brûle de l'huile.",
    },
  })),
  {
    id: "couvreCulasse", name: "Couvre-culasse", after: ["bobines"], axis: [0, 1, 0], travel: 70, explode: [0, 500, 0], shell: true,
    sheet: {
      role: "Ferme le haut du moteur, retient l'huile qui lubrifie les arbres à cames et porte le bouchon de remplissage.",
      material: "Alliage d'aluminium moulé, peint",
      data: [["Couple des vis", "8 à 10 N·m"], ["Étanchéité", "Joint caoutchouc"]],
      tip: "Serrez les vis en partant du centre : un couvre-culasse voilé fuit.",
    },
  },
  {
    id: "carterDistrib", name: "Carter de distribution", after: ["damper"], axis: [-1, 0, 0], travel: 55, explode: [-190, 60, 0], rest: FRONT, shell: true,
    sheet: {
      role: "Protège la courroie de distribution de la poussière, de l'eau et de l'huile.",
      material: "Polyamide renforcé de fibres de verre",
      data: [["Couple des vis", "8 N·m"]],
      tip: "Une trace d'huile à l'intérieur révèle un joint d'arbre qui fuit : il faut le réparer avant de poser une courroie neuve.",
    },
  },
  {
    id: "courroieDistrib", name: "Courroie de distribution", after: ["carterDistrib"], axis: [-1, 0, 0], travel: 40, explode: [-130, 60, 0], rest: FRONT,
    sheet: {
      role: "Synchronise les arbres à cames avec le vilebrequin. Elle entraîne aussi la pompe à eau.",
      material: "Caoutchouc HNBR, cordes en fibre de verre",
      data: [["Rapport", "2 tours de vilebrequin pour 1 tour d'arbre à cames"], ["Remplacement", "80 000 à 160 000 km selon constructeur"]],
      tip: "Alignez les repères blancs avant la dépose. Un décalage d'une dent dérègle le moteur ; une rupture peut faire heurter soupapes et pistons.",
    },
  },
  {
    id: "tendeur", name: "Galet tendeur", after: ["courroieDistrib"], axis: [-1, 0, 0], travel: 40, explode: [-70, 0, -90], rest: FRONT,
    sheet: {
      role: "Maintient la tension de la courroie de distribution en appuyant sur son dos.",
      material: "Galet en acier sur roulement à billes",
      data: [["Couple", "20 à 25 N·m"]],
      tip: "Il se remplace toujours avec la courroie : un roulement grippé la détruit.",
    },
  },
  {
    id: "pompeEau", name: "Pompe à eau", after: ["courroieDistrib"], axis: [-1, 0, 0], travel: 50, explode: [-80, 0, 40], rest: FRONT,
    sheet: {
      role: "Fait circuler le liquide de refroidissement entre le bloc, la culasse et le radiateur.",
      material: "Corps en aluminium, turbine en bronze",
      data: [["Débit", "100 à 150 L/min à haut régime"], ["Couple des vis", "10 N·m"]],
      tip: "On la change souvent en même temps que la distribution, car il faut déposer la courroie pour y accéder.",
    },
  },
  {
    id: "pignonVilo", name: "Pignon de vilebrequin", after: ["courroieDistrib"], axis: [-1, 0, 0], travel: 70, explode: [-70, -80, 0], rest: FRONT,
    sheet: {
      role: "Entraîne la courroie de distribution. Une clavette fixe sa position sur l'arbre.",
      material: "Acier fritté",
      data: [["Nombre de dents", "22"]],
      tip: "Vérifiez la clavette : si elle est marquée, tout le calage devient faux.",
    },
  },
  ...(["in", "ex"] as const).map((s): PartDef => ({
    id: s === "in" ? "pignonAdm" : "pignonEch", name: `Pignon d'arbre à cames ${s === "in" ? "d'admission" : "d'échappement"}`,
    after: ["courroieDistrib"], axis: [-1, 0, 0], travel: 40, explode: [-90, 370, 0], rest: FRONT,
    sheet: {
      role: `Reçoit le mouvement de la courroie et fait tourner l'arbre à cames ${s === "in" ? "d'admission" : "d'échappement"} deux fois moins vite que le vilebrequin.`,
      material: "Acier fritté",
      data: [["Nombre de dents", "44"], ["Couple de la vis", "45 à 60 N·m"]],
      tip: "Immobilisez le pignon avec un outil de blocage, jamais avec la courroie.",
    },
  })),
  {
    id: "rampeInjection", name: "Rampe d'injection", after: [], axis: [0, 0.8, 0.6], travel: 60, explode: [0, 330, 80],
    sheet: {
      role: "Alimente les quatre injecteurs, qui pulvérisent l'essence dans les conduits d'admission.",
      material: "Aluminium, injecteurs en acier inoxydable",
      data: [["Pression", "3,5 bar environ"], ["Type", "Injection indirecte multipoint"]],
      tip: "Faites tomber la pression du circuit avant d'ouvrir, et changez les joints toriques à chaque dépose.",
    },
  },
  {
    id: "collecteurAdm", name: "Collecteur d'admission", after: ["rampeInjection"], axis: [0, 0, 1], travel: 50, explode: [0, 180, 110],
    sheet: {
      role: "Répartit l'air entre les cylindres. Le boîtier papillon, à son entrée, règle le débit selon l'accélérateur.",
      material: "Polyamide, boîtier papillon en aluminium",
      data: [["Couple des vis", "20 N·m"], ["Conduits", "4, de longueur égale"]],
      tip: "Bouchez les conduits avec un chiffon propre après la dépose : un écrou tombé dedans finit sur un piston.",
    },
  },
  {
    id: "collecteurEch", name: "Collecteur d'échappement", after: [], axis: [0, 0, -1], travel: 50, explode: [0, 40, -220], front: true,
    sheet: {
      role: "Rassemble les gaz brûlés des quatre cylindres vers la ligne d'échappement. La sonde lambda y mesure l'oxygène restant.",
      material: "Fonte ou acier inoxydable",
      data: [["Température des gaz", "jusqu'à 900 °C"], ["Couple des écrous", "20 à 25 N·m"]],
      tip: "Imprégnez les écrous de dégrippant avant de les desserrer : ils cassent facilement.",
    },
  },
  {
    id: "paliersAac", name: "Chapeaux de paliers d'arbres à cames", after: ["couvreCulasse"], inside: ["couvreCulasse", "carterDistrib"], axis: [0, 1, 0], travel: 40, explode: [0, 430, 0],
    sheet: {
      role: "Maintiennent les deux arbres à cames sur la culasse. Un film d'huile sépare l'arbre du palier.",
      material: "Alliage d'aluminium",
      data: [["Nombre", "10"], ["Couple des vis", "10 à 12 N·m"]],
      tip: "Desserrez-les progressivement, en spirale depuis l'extérieur : les ressorts de soupapes poussent sur les arbres.",
    },
  },
  ...(["in", "ex"] as const).map((s): PartDef => ({
    id: s === "in" ? "aacAdm" : "aacEch", name: `Arbre à cames ${s === "in" ? "d'admission" : "d'échappement"}`,
    after: ["paliersAac", s === "in" ? "pignonAdm" : "pignonEch"], axis: [0, 1, 0], travel: 40, explode: [0, 370, 0],
    sheet: {
      role: `Ouvre les huit soupapes ${s === "in" ? "d'admission" : "d'échappement"} au bon moment grâce à la forme de ses cames.`,
      material: "Fonte trempée ou acier cémenté",
      data: [["Levée de came", "7,5 mm"], ["Cames", "8, soit 2 par cylindre"], ["Vitesse", "La moitié du vilebrequin"]],
      tip: "Huilez les cames avant remontage : au premier démarrage, l'huile met quelques secondes à arriver.",
    },
  })),
  {
    id: "poussoirs", name: "Poussoirs hydrauliques", parent: "culasse", after: ["aacAdm", "aacEch"], inside: ["couvreCulasse"], axis: [0, 1, 0], travel: 40, explode: [0, 85, 0],
    sheet: {
      role: "Transmettent le mouvement des cames aux soupapes et rattrapent le jeu automatiquement grâce à la pression d'huile.",
      material: "Acier cémenté",
      data: [["Nombre", "16"], ["Diamètre", "29 mm"]],
      tip: "Rangez-les dans l'ordre : chacun s'est rodé avec sa came.",
    },
  },
  {
    id: "visCulasse", name: "Vis de culasse", after: ["aacAdm", "aacEch"], inside: ["couvreCulasse"], axis: [0, 1, 0], travel: 160, explode: [0, 470, 0],
    sheet: {
      role: "Plaquent la culasse sur le bloc malgré la pression de combustion.",
      material: "Acier haute résistance, classe 10.9",
      data: [["Nombre", "10"], ["Serrage type", "20 N·m, puis 90° + 90°"]],
      tip: "Serrez en spirale depuis le centre, en plusieurs passes. Ces vis s'allongent au serrage : on les remplace à chaque dépose.",
    },
  },
  {
    id: "culasse", name: "Culasse", after: ["visCulasse", "collecteurAdm", "collecteurEch"], axis: [0, 1, 0], travel: 50, explode: [0, 265, 0], rest: [90, 0, 0], shell: true,
    sheet: {
      role: "Ferme le haut des cylindres et forme les chambres de combustion. Elle porte les soupapes, les bougies et les arbres à cames.",
      material: "Alliage d'aluminium",
      data: [["Soupapes", "16, soit 4 par cylindre"], ["Chambres", "En toit, bougie centrale"], ["Planéité", "0,05 mm maximum"]],
      tip: "Attendez le refroidissement complet avant de la desserrer, sinon elle se voile.",
    },
  },
  {
    id: "ressorts", name: "Ressorts et coupelles", parent: "culasse", after: ["poussoirs", "culasse"], inside: ["couvreCulasse"], axis: [0, 1, 0], travel: 50, explode: [0, 45, 0],
    sheet: {
      role: "Referment les soupapes et les plaquent sur leur siège. Les coupelles et leurs clavettes retiennent chaque ressort.",
      material: "Acier au chrome-silicium",
      data: [["Nombre", "16"], ["Longueur montée", "38 mm"]],
      tip: "Un ressort comprimé peut blesser : utilisez toujours un lève-soupapes et portez des lunettes.",
    },
  },
  ...(["in", "ex"] as const).map((s): PartDef => ({
    id: s === "in" ? "soupapesAdm" : "soupapesEch", name: `Soupapes ${s === "in" ? "d'admission" : "d'échappement"}`, parent: "culasse",
    after: ["ressorts"], axis: [0, -0.95, s === "in" ? -0.32 : 0.32], travel: 110, explode: [0, -45, 0], rest: [s === "in" ? -19 : 19, 0, 0],
    sheet: {
      role: s === "in" ? "Laissent entrer l'air et l'essence dans le cylindre, puis ferment la chambre de façon étanche." : "Laissent sortir les gaz brûlés, puis ferment la chambre de façon étanche.",
      material: s === "in" ? "Acier au chrome-silicium" : "Acier austénitique réfractaire",
      data: [["Nombre", "8"], ["Diamètre de tête", s === "in" ? "28 mm" : "24 mm"], ["Température en service", s === "in" ? "300 à 500 °C" : "700 à 800 °C"]],
      tip: s === "in" ? "Elles sont plus grandes que celles d'échappement : il est plus difficile de remplir un cylindre que de le vider." : "Leur portée se contrôle au rodage : l'anneau mat doit être continu.",
    },
  })),
  {
    id: "joint", name: "Joint de culasse", after: ["culasse"], axis: [0, 1, 0], travel: 25, explode: [0, 225, 0],
    sheet: {
      role: "Assure l'étanchéité entre le bloc et la culasse pour les gaz, l'huile et l'eau à la fois.",
      material: "Acier multicouche",
      data: [["Épaisseur serrée", "1,5 mm"], ["Pression à contenir", "50 à 80 bar"]],
      tip: "Il ne se réutilise jamais. De la mayonnaise sous le bouchon d'huile est le signe classique d'un joint percé.",
    },
  },
  {
    id: "filtreHuile", name: "Filtre à huile", after: [], axis: [0, 0, -1], travel: 40, explode: [0, 0, -150], rest: [-90, 0, 0], front: true,
    sheet: {
      role: "Retient les particules métalliques et les suies avant que l'huile n'atteigne les paliers.",
      material: "Boîtier en acier, élément filtrant en papier",
      data: [["Finesse", "10 à 20 µm"], ["Remplacement", "À chaque vidange"]],
      tip: "Huilez le joint neuf, puis serrez à la main : trois quarts de tour après le contact.",
    },
  },
  {
    id: "volant", name: "Volant moteur", after: [], axis: [1, 0, 0], travel: 50, explode: [170, -110, 0], rest: REAR,
    sheet: {
      role: "Régularise la rotation entre deux explosions. Sa couronne dentée reçoit le démarreur et sa face reçoit l'embrayage.",
      material: "Fonte, couronne en acier trempé",
      data: [["Diamètre", "268 mm"], ["Dents de la couronne", "108"], ["Couple des vis", "60 à 80 N·m"]],
      tip: "Il est lourd : dévissez en croix et gardez une vis en place jusqu'au moment de le saisir.",
    },
  },
  {
    id: "carterHuile", name: "Carter d'huile", after: [], axis: [0, -1, 0], travel: 80, explode: [0, -400, 0], shell: true,
    sheet: {
      role: "Réservoir d'huile du moteur. Son point le plus bas porte le bouchon de vidange.",
      material: "Tôle d'acier emboutie",
      data: [["Capacité", "4 à 4,5 L"], ["Couple des vis", "10 N·m"], ["Bouchon de vidange", "25 à 35 N·m"]],
      tip: "Vidangez avant la dépose, et regardez au fond : des paillettes brillantes annoncent un coussinet usé.",
    },
  },
  {
    id: "pompeHuile", name: "Pompe à huile et crépine", after: ["carterHuile"], inside: ["carterHuile"], axis: [0, -1, 0], travel: 50, explode: [0, -290, 0],
    sheet: {
      role: "Aspire l'huile à travers la crépine et l'envoie sous pression vers les paliers, les bielles et la culasse.",
      material: "Corps en aluminium, engrenages en acier",
      data: [["Pression à chaud", "2 à 4 bar"], ["Entraînement", "Par le vilebrequin"]],
      tip: "Remplissez-la d'huile avant remontage pour qu'elle s'amorce tout de suite.",
    },
  },
  ...four.map((i): PartDef => ({
    id: `chapeau${i + 1}`, name: `Chapeau de bielle n° ${i + 1}`, after: ["carterHuile", "pompeHuile"], inside: ["carterHuile"], axis: [0, -1, 0], travel: 40, explode: [0, -230, 0],
    sheet: {
      role: `Referme la tête de la bielle n° ${i + 1} autour du vilebrequin. Il porte un demi-coussinet.`,
      material: "Acier forgé",
      data: [["Serrage type", "20 N·m, puis 90°"], ["Jeu au maneton", "0,02 à 0,06 mm"]],
      tip: "Chapeau et bielle sont usinés ensemble : ils ne s'échangent pas. Les points blancs indiquent le numéro du cylindre.",
    },
  })),
  ...four.map((i): PartDef => ({
    id: `piston${i + 1}`, name: `Piston et bielle n° ${i + 1}`, after: [`chapeau${i + 1}`, "joint"], inside: ["culasse", "carterHuile"], axis: [0, 1, 0], travel: 170, explode: [0, 190, 0], rest: [90, 0, 0],
    sheet: {
      role: "Le piston reçoit la poussée de l'explosion. La bielle la transmet au vilebrequin, qui la change en rotation.",
      material: "Piston en alliage d'aluminium, bielle en acier forgé",
      data: [["Diamètre", "78 mm"], ["Entraxe de bielle", "135 mm"], ["Segments", "2 d'étanchéité, 1 racleur"], ["Jeu piston-chemise", "0,03 à 0,05 mm"]],
      tip: "La flèche gravée sur la calotte se place côté distribution. Décalez les coupes des segments de 120°.",
    },
  })),
  {
    id: "paliers", name: "Chapeaux de paliers de vilebrequin", after: ["carterHuile", "pompeHuile"], axis: [0, -1, 0], travel: 50, explode: [0, -175, 0],
    sheet: {
      role: "Tiennent le vilebrequin dans le bloc. Les demi-coussinets y forment, avec l'huile, un palier sans contact métallique.",
      material: "Fonte, coussinets en alliage de cuivre",
      data: [["Nombre", "5"], ["Serrage type", "20 N·m, puis 60°"], ["Jeu radial", "0,02 à 0,05 mm"]],
      tip: "Ils sont numérotés et orientés. Serrez du centre vers l'extérieur, puis vérifiez que l'arbre tourne librement.",
    },
  },
  {
    id: "vilebrequin", name: "Vilebrequin",
    after: ["paliers", "pignonVilo", "volant", ...four.map((i) => `chapeau${i + 1}`), ...four.map((i) => `piston${i + 1}`)],
    axis: [0, -1, 0], travel: 90, explode: [0, -110, 0],
    sheet: {
      role: "Transforme le va-et-vient des pistons en rotation. Ses contrepoids équilibrent les masses en mouvement.",
      material: "Acier forgé ou fonte à graphite sphéroïdal",
      data: [["Tourillons", "5, diamètre 50 mm"], ["Manetons", "4, diamètre 42 mm"], ["Rayon de manivelle", "41 mm, soit la moitié de la course"]],
      tip: "Posez-le bien à plat ou suspendez-le : il peut se déformer sous son propre poids.",
    },
  },
];

export const steps: StepDef[] = [
  { title: "Courroie d'accessoires", parts: ["courroieAcc"], tool: "Clé pour détendre la courroie",
    remove: "Détendez la courroie et sortez-la des poulies, vers la gauche.", install: "Placez la courroie dans les rainures de la poulie, puis sur l'alternateur, et tendez-la." },
  { title: "Alternateur", parts: ["alternateur"], tool: "Clé de 13", torque: "25 N·m",
    remove: "Batterie débranchée, retirez les deux vis et tirez l'alternateur vers vous.", install: "Présentez l'alternateur sur ses pattes et serrez les deux vis." },
  { title: "Poulie de vilebrequin", parts: ["damper"], tool: "Douille de 21 et outil de blocage", torque: "40 N·m + 90°",
    remove: "Bloquez le vilebrequin, retirez la vis centrale et sortez la poulie.", install: "Engagez la poulie sur la clavette et serrez la vis centrale." },
  { title: "Bobines d'allumage", parts: ["bobines"], tool: "Clé de 8", torque: "8 N·m",
    remove: "Débranchez le connecteur et tirez la rampe bien droit vers le haut.", install: "Enfoncez les quatre manchons sur les bougies, puis rebranchez." },
  { title: "Bougies", parts: four.map((i) => `bougie${i + 1}`), tool: "Clé à bougies de 16", torque: "20 à 25 N·m",
    remove: "Dévissez les quatre bougies et observez la couleur des électrodes.", install: "Vissez chaque bougie à la main d'abord, puis serrez au couple." },
  { title: "Couvre-culasse", parts: ["couvreCulasse"], tool: "Clé de 8", torque: "8 à 10 N·m",
    remove: "Retirez les vis du bord et soulevez le couvercle.", install: "Posez un joint neuf et serrez les vis en partant du centre." },
  { title: "Carter de distribution", parts: ["carterDistrib"], tool: "Clé de 8", torque: "8 N·m",
    remove: "Retirez les six vis et dégagez le carter vers la gauche.", install: "Emboîtez le carter sur la face avant et serrez les six vis." },
  { title: "Courroie de distribution", parts: ["courroieDistrib"], tool: "Outils de calage",
    remove: "Alignez les repères blancs, relâchez le tendeur et retirez la courroie.", install: "Vérifiez les repères, posez la courroie dent pour dent, puis tendez-la." },
  { title: "Galet tendeur", parts: ["tendeur"], tool: "Clé de 13", torque: "20 à 25 N·m",
    remove: "Retirez la vis centrale et sortez le galet.", install: "Placez le galet sur le bloc et posez la vis sans la bloquer." },
  { title: "Pompe à eau", parts: ["pompeEau"], tool: "Clé de 10", torque: "10 N·m",
    remove: "Circuit vidangé, retirez les trois vis et sortez la pompe de son logement.", install: "Posez un joint neuf et engagez la turbine dans le bloc." },
  { title: "Pignons de distribution", parts: ["pignonAdm", "pignonEch", "pignonVilo"], tool: "Outil de blocage et clé de 17", torque: "45 à 60 N·m",
    remove: "Bloquez chaque pignon et sortez-le de son arbre.", install: "Remontez les trois pignons, repères blancs vers le haut." },
  { title: "Rampe d'injection", parts: ["rampeInjection"], tool: "Clé de 10", torque: "10 N·m",
    remove: "Faites tomber la pression d'essence, puis dégagez la rampe et ses injecteurs.", install: "Huilez les joints toriques neufs et enfoncez les quatre injecteurs ensemble." },
  { title: "Collecteur d'admission", parts: ["collecteurAdm"], tool: "Clé de 13", torque: "20 N·m",
    remove: "Retirez les vis de la bride et reculez le collecteur.", install: "Posez les joints neufs et plaquez la bride contre la culasse." },
  { title: "Collecteur d'échappement", parts: ["collecteurEch"], tool: "Douille de 13 et dégrippant", torque: "20 à 25 N·m",
    remove: "Desserrez les écrous et tirez le collecteur vers vous.", install: "Posez un joint neuf et serrez les écrous du centre vers l'extérieur." },
  { title: "Paliers d'arbres à cames", parts: ["paliersAac"], tool: "Clé de 8", torque: "10 à 12 N·m",
    remove: "Desserrez les vis petit à petit, de l'extérieur vers le centre.", install: "Remettez chaque chapeau à sa place et serrez progressivement depuis le centre." },
  { title: "Arbres à cames", parts: ["aacAdm", "aacEch"], tool: "À la main",
    remove: "Soulevez les deux arbres bien à l'horizontale.", install: "Huilez les cames et posez les arbres dans leurs demi-paliers." },
  { title: "Poussoirs hydrauliques", parts: ["poussoirs"], tool: "Ventouse ou aimant",
    remove: "Sortez les poussoirs et rangez-les dans l'ordre.", install: "Huilez les poussoirs et remettez chacun dans son logement." },
  { title: "Vis de culasse", parts: ["visCulasse"], tool: "Douille Torx et clé dynamométrique", torque: "20 N·m + 90° + 90°",
    remove: "Desserrez les dix vis en spirale, de l'extérieur vers le centre.", install: "Posez des vis neuves et serrez en spirale depuis le centre, en trois passes." },
  { title: "Culasse", parts: ["culasse"], tool: "À deux personnes",
    remove: "Décollez la culasse et soulevez-la bien droit.", install: "Descendez la culasse sur les centreurs, sans déplacer le joint." },
  { title: "Ressorts de soupapes", parts: ["ressorts"], tool: "Lève-soupapes",
    remove: "Sur l'établi, comprimez chaque ressort et retirez ses clavettes.", install: "Comprimez chaque ressort et replacez ses deux clavettes." },
  { title: "Soupapes", parts: ["soupapesAdm", "soupapesEch"], tool: "À la main",
    remove: "Sortez les soupapes par la chambre de combustion.", install: "Huilez les tiges et glissez les soupapes dans leurs guides." },
  { title: "Joint de culasse", parts: ["joint"], tool: "Grattoir plastique",
    remove: "Retirez le joint et nettoyez le plan sans le rayer.", install: "Posez un joint neuf dans le bon sens, sur un plan propre et sec." },
  { title: "Filtre à huile", parts: ["filtreHuile"], tool: "Clé à filtre",
    remove: "Dévissez le filtre : il contient encore de l'huile.", install: "Huilez le joint et vissez à la main, puis trois quarts de tour." },
  { title: "Volant moteur", parts: ["volant"], tool: "Douille de 17 et outil de blocage", torque: "60 à 80 N·m",
    remove: "Bloquez la couronne, retirez les six vis en croix et sortez le volant.", install: "Présentez le volant et serrez six vis neuves en croix." },
  { title: "Carter d'huile", parts: ["carterHuile"], flipped: true, tool: "Clé de 10", torque: "10 N·m",
    remove: "Moteur vidangé et retourné, retirez les vis du pourtour et soulevez le carter.", install: "Déposez un cordon de joint et serrez les vis en croix." },
  { title: "Pompe à huile", parts: ["pompeHuile"], flipped: true, tool: "Clé de 13", torque: "20 N·m",
    remove: "Retirez la pompe avec sa crépine.", install: "Remplissez la pompe d'huile et fixez-la sur son palier." },
  { title: "Chapeaux de bielles", parts: four.map((i) => `chapeau${i + 1}`), flipped: true, tool: "Douille de 14 et clé dynamométrique", torque: "20 N·m + 90°",
    remove: "Retirez les deux vis de chaque chapeau et gardez-les avec leur bielle.", install: "Huilez les coussinets et posez chaque chapeau sur sa bielle." },
  { title: "Pistons et bielles", parts: four.map((i) => `piston${i + 1}`), tool: "Manche en bois, collier à segments",
    remove: "Poussez chaque ensemble par le bas et sortez-le par le haut du cylindre.", install: "Comprimez les segments et descendez chaque piston, flèche côté distribution." },
  { title: "Paliers de vilebrequin", parts: ["paliers"], flipped: true, tool: "Douille de 17 et clé dynamométrique", torque: "20 N·m + 60°",
    remove: "Desserrez les chapeaux de l'extérieur vers le centre et retirez-les.", install: "Huilez les coussinets et serrez du centre vers l'extérieur." },
  { title: "Vilebrequin", parts: ["vilebrequin"], flipped: true, tool: "À deux personnes",
    remove: "Soulevez le vilebrequin bien droit pour ne pas marquer les tourillons.", install: "Huilez les demi-coussinets et posez le vilebrequin bien à plat." },
];
