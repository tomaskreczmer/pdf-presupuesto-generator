'use client'

import { useState, useCallback } from 'react'

export default function Home() {
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)

  const handleFile = (f: File) => {
    if (f.type !== 'application/pdf') {
      setError('Solo se aceptan archivos PDF')
      return
    }
    setFile(f)
    setError(null)
    setSuccess(null)
  }

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files[0]
    if (f) handleFile(f)
  }, [])

  const handleGenerar = async () => {
    if (!file) return
    setLoading(true)
    setError(null)
    setSuccess(null)

    try {
      const formData = new FormData()
      formData.append('pdf', file)

      const res = await fetch('/api/generar-presupuesto', {
        method: 'POST',
        body: formData,
      })

      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || 'Error desconocido')
      }

      const patente = res.headers.get('X-Patente') || 'presupuesto'
      const tramite = res.headers.get('X-Tramite') || ''

      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${patente}.pdf`
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)

      setSuccess(`✅ Presupuesto N° ${tramite} generado para patente ${patente}`)
      setFile(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: '#F5F0EA',
      fontFamily: 'Georgia, serif',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '40px 20px',
    }}>

      {/* Header */}
      <div style={{
        background: '#7B1C2A',
        borderRadius: '12px 12px 0 0',
        padding: '28px 48px',
        width: '100%',
        maxWidth: '560px',
        textAlign: 'center',
      }}>
        <h1 style={{
          color: '#FFFFFF',
          fontSize: '26px',
          fontWeight: 'bold',
          margin: 0,
          letterSpacing: '0.5px',
        }}>
          Resolvé Tus Multas
        </h1>
        <p style={{ color: '#C9A84C', fontSize: '13px', margin: '6px 0 0' }}>
          Generador automático de presupuestos — Dra. Sofía Sola
        </p>
      </div>

      {/* Card */}
      <div style={{
        background: '#FFFFFF',
        borderRadius: '0 0 12px 12px',
        padding: '40px 48px',
        width: '100%',
        maxWidth: '560px',
        boxShadow: '0 8px 32px rgba(123,28,42,0.12)',
      }}>

        <p style={{ color: '#555', fontSize: '14px', marginBottom: '24px', lineHeight: '1.6' }}>
          Subí el PDF de la competencia y en segundos tenés el presupuesto
          listo con el diseño de <strong>Resolvé Tus Multas</strong>.
        </p>

        {/* Drop zone */}
        <div
          onDrop={handleDrop}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onClick={() => document.getElementById('fileInput')?.click()}
          style={{
            border: `2px dashed ${dragOver ? '#7B1C2A' : '#C9A84C'}`,
            borderRadius: '10px',
            padding: '36px 20px',
            textAlign: 'center',
            cursor: 'pointer',
            background: dragOver ? '#FFF5F5' : '#FFFDF9',
            transition: 'all 0.2s ease',
            marginBottom: '24px',
          }}
        >
          <input
            id="fileInput"
            type="file"
            accept=".pdf"
            style={{ display: 'none' }}
            onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
          />

          {file ? (
            <>
              <div style={{ fontSize: '36px', marginBottom: '8px' }}>📄</div>
              <p style={{ color: '#7B1C2A', fontWeight: 'bold', margin: 0, fontSize: '15px' }}>
                {file.name}
              </p>
              <p style={{ color: '#999', fontSize: '12px', margin: '4px 0 0' }}>
                {(file.size / 1024).toFixed(1)} KB — clic para cambiar
              </p>
            </>
          ) : (
            <>
              <div style={{ fontSize: '40px', marginBottom: '10px' }}>📂</div>
              <p style={{ color: '#7B1C2A', fontWeight: 'bold', margin: 0, fontSize: '15px' }}>
                Arrastrá el PDF acá
              </p>
              <p style={{ color: '#999', fontSize: '13px', margin: '6px 0 0' }}>
                o hacé clic para seleccionar el archivo
              </p>
            </>
          )}
        </div>

        {/* Error */}
        {error && (
          <div style={{
            background: '#FFF0F0',
            border: '1px solid #F5C6CB',
            borderRadius: '8px',
            padding: '12px 16px',
            marginBottom: '20px',
            color: '#7B1C2A',
            fontSize: '14px',
          }}>
            ❌ {error}
          </div>
        )}

        {/* Success */}
        {success && (
          <div style={{
            background: '#F0FFF4',
            border: '1px solid #C3E6CB',
            borderRadius: '8px',
            padding: '12px 16px',
            marginBottom: '20px',
            color: '#2E7D32',
            fontSize: '14px',
          }}>
            {success}
          </div>
        )}

        {/* Button */}
        <button
          onClick={handleGenerar}
          disabled={!file || loading}
          style={{
            width: '100%',
            padding: '16px',
            background: !file || loading ? '#CCC' : '#7B1C2A',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '8px',
            fontSize: '16px',
            fontWeight: 'bold',
            cursor: !file || loading ? 'not-allowed' : 'pointer',
            fontFamily: 'Georgia, serif',
            letterSpacing: '0.5px',
            transition: 'background 0.2s ease',
          }}
        >
          {loading ? '⏳ Generando presupuesto...' : '📋 Generar Presupuesto'}
        </button>

        {loading && (
          <p style={{
            textAlign: 'center',
            color: '#C9A84C',
            fontSize: '13px',
            marginTop: '12px',
            fontStyle: 'italic',
          }}>
            Analizando multas y calculando ahorro...
          </p>
        )}

        {/* Info */}
        <div style={{
          marginTop: '28px',
          padding: '16px',
          background: '#FFF8E1',
          borderRadius: '8px',
          borderLeft: '3px solid #C9A84C',
        }}>
          <p style={{ margin: 0, fontSize: '12px', color: '#666', lineHeight: '1.7' }}>
            <strong style={{ color: '#7B1C2A' }}>¿Cómo funciona?</strong><br />
            1. Subís el PDF de la competencia (SinFotoMultas u otro)<br />
            2. El sistema extrae las multas automáticamente<br />
            3. Calcula el precio al 65% + cuotas (+20%)<br />
            4. Descargás el PDF listo para enviar al cliente
          </p>
        </div>
      </div>

      <p style={{ color: '#999', fontSize: '12px', marginTop: '20px' }}>
        wa.link/ResolveTusMultas · Resolvé Tus Multas © 2025
      </p>
    </div>
  )
}
