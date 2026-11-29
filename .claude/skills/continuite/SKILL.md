---
name: continuite
description: Règles pour faire avancer Sokoban Online sans interruption et à moindre coût — reprise depuis docs/REPRISE.md, délégation aux modèles légers, petits commits, passage de relais. À charger au début de toute session sur ce dépôt, et quand on dit « continue », « reprends » ou « avance le projet ».
---

# Continuité du projet Sokoban Online

Objectif : que le projet puisse toujours repartir, avec n'importe quelle session ou IA, en dépensant le moins de limite possible.

## 1. Démarrer

1. Lire `docs/REPRISE.md` en entier. C'est l'état du projet qui fait foi.
2. Lire seulement les fichiers nécessaires à la tâche suivante. Ne pas relire tout le dépôt, ni le document de conception en entier si `REPRISE.md` suffit.
3. Choisir la tâche :
   - d'abord la première case non cochée (`- [ ]`) d'un plan **approuvé** dans `docs/superpowers/plans/` ;
   - sinon la première entrée de la section « File de tâches autonomes » de `REPRISE.md`.
   - S'il n'y a ni l'un ni l'autre, s'arrêter et le dire.
   - Ne jamais inventer de fonctionnalité qui n'est ni dans un plan approuvé ni dans cette file.

## 2. Déléguer selon la difficulté

Quand des sous-agents sont disponibles, le contrôleur coordonne et délègue :

| Type de travail | Modèle |
|---|---|
| Mécanique : textes, renommages, fichiers de niveaux, tests écrits d'après une consigne précise, docs | le plus léger (haiku) |
| Intégration courante sur plusieurs fichiers, relectures de petits changements | moyen (sonnet) |
| Règles du jeu (`packages/core`), réseau, serveur, architecture, relecture finale | le plus fort (opus) |

- Toujours préciser le modèle au lancement d'un sous-agent.
- Passer les consignes et les comptes rendus **par fichiers**, rangés dans `.superpowers/` (ignoré par git). Le sous-agent ne renvoie qu'un résumé de moins de 15 lignes.
- Un seul sous-agent à la fois modifie le code. Les relecteurs peuvent tourner en parallèle.

## 3. Petits pas

- Une tâche se termine par `npm test` et `npm run typecheck` au vert, puis un commit.
- Ne jamais laisser une tâche à moitié faite sans commit. Si le temps manque, commiter ce qui marche et noter le reste dans `REPRISE.md`.
- Chaque message de commit se termine par la ligne d'attribution de l'IA qui l'a fait.

## 4. Après chaque tâche

Mettre à jour `docs/REPRISE.md` :
- cocher ou retirer la tâche faite ;
- noter la prochaine étape ;
- consigner chaque décision prise sans l'avis de Ghassan, avec ce qu'elle coûterait si elle était fausse.

Puis commiter.

## 5. Limite proche

Si Ghassan dit que sa limite approche, ou si la session devient très longue :
1. s'arrêter au prochain commit propre ;
2. mettre `REPRISE.md` à jour ;
3. donner le message de reprise qui se trouve en bas de `REPRISE.md`.

## 6. Ce qui demande toujours l'accord de Ghassan

Quelle que soit l'IA :
- fusionner ou pousser sur `main`, ce qui met le jeu en ligne pour tout le monde ;
- créer un compte, une clé ou un service ;
- supprimer des fichiers, des branches ou des données ;
- ajouter un service payant.

Le travail autonome se fait **sur une branche** et se termine par une demande de fusion (pull request).
