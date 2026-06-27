import { ImageResponse } from 'next/og'

export const size = { width: 512, height: 512 }
export const contentType = 'image/png'

export default function AppIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          background: '#111111',
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '20%',
        }}
      >
        <div
          style={{
            fontSize: 220,
            fontWeight: 800,
            color: '#E0A820',
            fontFamily: 'monospace',
            letterSpacing: '-12px',
            lineHeight: 1,
          }}
        >
          CS
        </div>
      </div>
    ),
    size,
  )
}
