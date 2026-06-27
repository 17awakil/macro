import { ImageResponse } from 'next/og'

export const size = { width: 180, height: 180 }
export const contentType = 'image/png'

export default function AppleIcon() {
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
          borderRadius: '22%',
        }}
      >
        <div
          style={{
            fontSize: 78,
            fontWeight: 800,
            color: '#E0A820',
            fontFamily: 'monospace',
            letterSpacing: '-4px',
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
