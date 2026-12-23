"""Komponen Listening/Reading untuk skor berskala TOEIC (Non-FSIP).

Kolom baru boleh kosong: data lama tetap hanya punya total.
"""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0033_label_fsip'),
    ]

    operations = [
        migrations.AddField(
            model_name='skor',
            name='listening',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='skor',
            name='reading',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='perubahanskorimpor',
            name='listening_lama',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='perubahanskorimpor',
            name='reading_lama',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='perubahanskorimpor',
            name='listening_baru',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='perubahanskorimpor',
            name='reading_baru',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
    ]
