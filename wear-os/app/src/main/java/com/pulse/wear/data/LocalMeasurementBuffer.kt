package com.pulse.wear.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.time.Instant

/**
 * Persistent on-watch SQLite ring buffer for heart rate readings.
 * Buffers high-rate sensor samples between 5-second upload batches and preserves
 * measurements across temporary Wi-Fi/LTE dropouts or free-tier quota pauses.
 */
class LocalMeasurementBuffer(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS buffered_measurements (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                bpm INTEGER NOT NULL,
                accuracy TEXT NOT NULL,
                mode TEXT NOT NULL,
                recorded_at_iso TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            "CREATE INDEX IF NOT EXISTS idx_buffer_id ON buffered_measurements(id ASC)"
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        db.execSQL("DROP TABLE IF EXISTS buffered_measurements")
        onCreate(db)
    }

    @Synchronized
    fun enqueue(
        bpm: Int,
        accuracy: String,
        mode: WearMonitoringMode,
        recordedAt: Instant = Instant.now()
    ): Int {
        if (bpm !in 20..260 || mode == WearMonitoringMode.PAUSED) {
            return count()
        }

        val db = writableDatabase
        val values = ContentValues().apply {
            put("bpm", bpm)
            put("accuracy", accuracy)
            put("mode", mode.wireValue)
            put("recorded_at_iso", recordedAt.toString())
        }
        db.insert("buffered_measurements", null, values)

        // Cap offline storage to MAX_BUFFER_ROWS (FIFO eviction) so watch flash never fills
        db.execSQL(
            """
            DELETE FROM buffered_measurements
            WHERE id NOT IN (
                SELECT id FROM buffered_measurements
                ORDER BY id DESC
                LIMIT $MAX_BUFFER_ROWS
            )
            """.trimIndent()
        )

        return countInternal(db)
    }

    @Synchronized
    fun peekBatch(limit: Int = MAX_BATCH_SIZE): List<BufferedMeasurement> {
        val db = readableDatabase
        val result = ArrayList<BufferedMeasurement>(limit)
        db.rawQuery(
            """
            SELECT id, bpm, accuracy, mode, recorded_at_iso
            FROM buffered_measurements
            ORDER BY id ASC
            LIMIT ?
            """.trimIndent(),
            arrayOf(limit.toString())
        ).use { cursor ->
            while (cursor.moveToNext()) {
                result.add(
                    BufferedMeasurement(
                        id = cursor.getLong(0),
                        bpm = cursor.getInt(1),
                        accuracy = cursor.getString(2),
                        mode = cursor.getString(3),
                        recordedAtIso = cursor.getString(4)
                    )
                )
            }
        }
        return result
    }

    @Synchronized
    fun deleteByIds(ids: List<Long>): Int {
        if (ids.isEmpty()) return count()
        val db = writableDatabase
        val placeholders = ids.joinToString(",") { "?" }
        val args = ids.map { it.toString() }.toTypedArray()
        db.delete("buffered_measurements", "id IN ($placeholders)", args)
        return countInternal(db)
    }

    @Synchronized
    fun count(): Int = countInternal(readableDatabase)

    private fun countInternal(db: SQLiteDatabase): Int {
        db.rawQuery("SELECT COUNT(*) FROM buffered_measurements", null).use { cursor ->
            return if (cursor.moveToFirst()) cursor.getInt(0) else 0
        }
    }

    companion object {
        private const val DB_NAME = "pulse_watch_buffer.db"
        private const val DB_VERSION = 1
        const val MAX_BATCH_SIZE = 150
        private const val MAX_BUFFER_ROWS = 40_000
    }
}
