# Godot voor Stellar Studio

Godot-projecten starten in een paneel van Stellar Studio (zonder eigen venster) of een venster, scènes uitvoeren, exporteren en openen in de Godot-editor, met tools waarmee agents het spel controleren, bekijken en spelen.

## Installeren

Open **Extensies** in Stellar Studio, zoek **Godot** van **Ster-Software** en kies **Installeren**.

Voor handmatige installatie: pak het bronarchief van een release uit in `~/.stellar/extensions/@ster-software/godot/`, met `manifest.json` direct in die map.

## Gebruik

Open een map met `project.godot`. Het Godot-icoon verschijnt in de activiteitenbalk. De zijbalk toont het project, scènes, autoloads, exportinstellingen en plug-ins. Start het spel of één scène, herstart of stop de spelterminal, exporteer met een preset of open de Godot-editor.

Het spel draait standaard in het paneel **Spel**: Godot start in zijn embedded-modus (zoals in de Game-tab van de editor), zonder venster of Dock-icoon, en het paneel toont het beeld. Klikken en slepen gaan als muis naar het spel, toetsen als toetsen. Wil je liever een gewoon venster, kies dan bij **Instellingen → Extensies → Godot** voor *Een eigen venster*, of gebruik **Godot: spel starten in een venster**.

Klik met rechts op een `.tscn`-bestand om die scène te starten. In het commandopalet staan **Godot: spel starten**, **Godot: spel starten in een venster**, **Godot: openen in de editor** en **Godot: deze scène starten**.

### Voor agents

De tools `godot_check`, `godot_run`, `godot_screenshot`, `godot_tree`, `godot_tap`, `godot_swipe`, `godot_key`, `godot_type`, `godot_logs`, `godot_stop` en `godot_project` controleren scripts en scènes zonder het spel te starten, en starten, bekijken en bespelen het spel. Daarvoor draait het spel met een kleine bridge (`bridge/stellar_bridge.gd`) als main loop, die via Godots remote debugger met de extensie praat. Het project zelf verandert daarbij niet.

Bij **Nieuw project** staat het sjabloon **Godot-spel**.

## Vereisten en toegang

Stellar Studio 2.0 of nieuwer en Godot 4 (voor het Spel-paneel op de Mac Godot 4.5 of nieuwer, met de embedded-modus). De extensie zoekt Godot op je PATH en op gangbare installatielocaties. Voor exporteren zijn Godots exporttemplates nodig.

De extensie gebruikt bestanden en processen om projectgegevens te lezen en Godot te starten. Toegangsrechten zijn informatief; extensies draaien met de rechten van Stellar.

Broncode: https://github.com/Ster-Software/stellar-godot

Het Godot-logo (`icon.png`) is van Andrea Calabró, onder [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
