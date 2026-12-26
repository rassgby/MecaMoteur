# Atelier virtuel

Un atelier en réalité virtuelle où l'on démonte et remonte une machine à la main. Il s'ouvre dans le navigateur d'un casque Meta Quest, ou à l'écran d'un ordinateur.

Premier module : **génie mécanique**, un moteur 4 cylindres essence de 43 pièces démontables.

## Lancer l'atelier

Il faut Node.js 22.18 ou plus récent. La première fois, installez les dépendances :

```bash
npm install
```

### Sur l'ordinateur

```bash
npm run dev
```

Ouvrez ensuite http://localhost:5173.

### Dans le Quest

1. Mettez le casque et l'ordinateur sur le même Wi-Fi.
2. Lancez :

   ```bash
   npm run casque
   ```

3. Dans le navigateur du casque, ouvrez l'adresse « Network » affichée, par exemple `https://192.168.1.43:5443`.
4. Le navigateur signale un certificat inconnu, car il est fabriqué sur votre ordinateur. Choisissez « Paramètres avancés », puis « Continuer ».
5. Ouvrez l'atelier, puis appuyez sur « Entrer en VR ».

Tant que cette commande tourne, tout appareil du même Wi-Fi peut ouvrir la page. Ctrl + C l'arrête. L'atelier ne charge rien depuis Internet.

Si la page ne s'ouvre pas dans le casque, le pare-feu de l'ordinateur ou le Wi-Fi bloque la connexion entre appareils. C'est fréquent sur les réseaux d'établissement : essayez un partage de connexion.

## Commandes

| Action | Manettes Quest | Mains nues | Souris |
| --- | --- | --- | --- |
| Prendre une pièce | Gâchette ou poignée, au contact ou au rayon | Pincer | Glisser |
| La sortir | Tirer dans le sens de la flèche | Tirer dans le sens de la flèche | Glisser dans le sens de la flèche |
| La remonter | L'approcher de son emplacement et lâcher | L'approcher et relâcher | Déposer sur l'emplacement |
| Démonter ou remonter d'un geste | | | Double-clic |
| Approcher ou tourner la pièce tenue | Joystick | Bouger la main | Molette pour l'approcher ou l'éloigner |
| Se déplacer | Joystick | Marcher | Flèches ou Z Q S D ; R et F pour monter ou descendre ; boutons à l'écran |
| Tourner la tête | Joystick, ou se tourner | Se tourner | Glisser, ou A et E, ou boutons ⟲ ⟳ |
| Faire le tour de la machine | Marcher autour | Marcher autour | Clic droit et glisser |
| Décaler la vue | | | Maj et glisser, ou bouton du milieu |
| Zoomer, dézoomer | S'approcher, reculer | S'approcher, reculer | Molette vers le point visé, touches + et −, boutons |
| Revenir devant la machine | | | Bouton « Recentrer » |
| Retourner la machine | A ou X, sans outil en main | Panneau de droite | Bouton « Retourner » |
| Transparence | B ou Y | Panneau de droite | Bouton « Transparence » |

À l'écran, la vue est celle d'une personne debout dans l'atelier : glisser vers la droite fait regarder à droite. On peut marcher tout en tenant une pièce. Une pièce libre ne vient que si on la tire dans le sens de sa flèche, visible au survol ; dans une autre direction, le glissement tourne la vue. Un petit coup sec sur une pièce bloquée affiche ce qu'il faut retirer d'abord.

Sur un clavier QWERTY, les touches sont W A S D pour marcher, Q et E pour se tourner.

## Vis et outils

Premier essai de vissage à la main, sur une seule pièce : le **couvre-culasse** et ses 10 vis. Les autres pièces se retirent encore directement. Retirez d'abord la rampe de bobines, qui passe au-dessus.

Les outils sont sur la desserte rouge, à droite du moteur. Une douille de 13 s'y trouve aussi : elle n'entre pas sur ces vis.

| Action | Casque | Souris |
| --- | --- | --- |
| Prendre un outil | Le saisir et garder la main fermée | Cliquer dessus, ou sur son bouton |
| L'emboîter sur une vis | Approcher la douille de la tête : elle se place seule | Viser la vis |
| Tourner | Tourner le manche autour de la vis, revenir, recommencer. La visseuse tourne seule | Maintenir le clic |
| Inverser le cliquet | A ou X | Automatique |
| Retirer l'outil de la vis | L'éloigner | Relâcher le clic |
| Reposer l'outil | Ouvrir la main loin de la vis | Échap |
| Remettre une vis | La prendre dans le bac bleu et la lâcher près d'un trou | Cliquer sur le trou |

Au démontage, la vis résiste, cède, puis sort en deux tours et rejoint le bac. Le couvercle ne se libère qu'à la dernière vis.

Au remontage, amenez toutes les vis au contact, puis serrez à la clé dynamométrique, du centre vers les bords, jusqu'au déclic à 9 N·m. Un serrage dans le désordre est refusé, et compté comme une erreur en évaluation.

Si vous ouvrez la main alors que l'outil est emboîté, il reste sur la vis : reprenez-le par le manche. Mains nues, il n'y a pas de vibration, seulement l'image et le son.

Le bouton **Vis et outils** désactive tout cela : les pièces se retirent alors directement, vis comprises.

## Les quatre modes

- **Exploration** : tout est libre, dans la limite de l'ordre mécanique. Une pièce coincée derrière une autre refuse de sortir et dit laquelle retirer.
- **Démontage guidé** : 30 étapes, avec l'outil et le couple de serrage.
- **Remontage guidé** : le même parcours, à l'envers, depuis les établis.
- **Évaluation** : remontage chronométré, sans aide. Les erreurs d'ordre, d'outil et de serrage sont comptées.

Les couples de serrage et les cotes sont des valeurs typiques, choisies pour l'enseignement. Ils ne remplacent pas la documentation d'un moteur réel. Faites-les relire par un enseignant avant un usage en cours.

## Ajouter une machine ou un département

Une machine est un objet `MachineModule`, décrit dans [src/core/types.ts](src/core/types.ts). Prenez [le moteur](src/modules/mecanique/moteur4/index.ts) comme modèle :

1. Créez un dossier, par exemple `src/modules/electrique/moteur-asynchrone/`.
2. Décrivez les pièces : nom, fiche, direction de sortie (`axis`) et pièces à retirer avant (`after`). L'ordre de remontage s'en déduit.
3. Décrivez les étapes du parcours guidé, dans l'ordre du démontage.
4. Construisez les formes avec les outils de [src/core/geo.ts](src/core/geo.ts), en millimètres.
5. Pour qu'une pièce soit tenue par de vraies vis, ajoutez `screws` à sa forme : position, clé, couple et ordre de serrage. `valveCover()`, dans [fixe.ts](src/modules/mecanique/moteur4/fixe.ts), sert d'exemple.
6. Ajoutez le module à la liste de [src/modules/index.ts](src/modules/index.ts). Il apparaît sur la page d'accueil.

La saisie, les établis, les modes, l'évaluation et les panneaux du casque fonctionnent alors sans code supplémentaire. Le type `MachineModule` demande encore des notions propres aux moteurs (`cylinders`, `gas`, `strokeNames`). Pour une machine sans cylindre, mettez `cylinders: 0` ; le bouton « Faire tourner » et sa légende seront à adapter.

## Organisation du code

- `src/core/` : géométrie, pièces, règles de montage, vissage (`drive.ts`), outils (`tools.ts`, `toolkit.ts`), salle, sons.
- `src/input/` : souris (`desktop.ts`), manettes et mains (`xr.ts`).
- `src/ui/` : interface à l'écran et panneaux du casque.
- `src/modules/` : les machines, par département.

## Vérifier une modification

```bash
npm run check
```

```bash
npm test
```

Pour essayer le mode casque sans casque, lancez `npm run dev` et ouvrez http://localhost:5173/?emulateur : la page simule un Quest 3.

## Technologies

Babylon.js 9, WebXR, TypeScript et Vite. IWER simule le casque pendant les essais seulement ; il ne fait pas partie de la version construite.

Le nom du dossier contient « : » (le Finder affiche « AR/VR »), un caractère que Vite refuse. `scripts/vite.mjs` contourne cela avec un lien dans `~/.cache/atelier-vr/`. Renommer le dossier, par exemple en « AR-VR », rend ce lien inutile.
