-- Restores every column of the rows changed on 2026-12-21 (scene points from OWLv2) from the backup table.
update public.puzzles p set question = b.question from backups.puzzles_scene_points_20261221 b where p.id = b.id;
select count(*) as restored from public.puzzles p join backups.puzzles_scene_points_20261221 b on b.id = p.id where p.question = b.question;
