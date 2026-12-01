# Let's Talk with Maks (`lets_talk_with_maks`)

A real-time cross-platform messaging mobile and web application built with **React Native (Expo)** and **Supabase**, featuring a custom **Neon Purple & Midnight** visual identity, 1-on-1 private direct messaging, group channels, live presence tracking, and cloud media sharing.

## App Preview

> _(Screenshots coming soon)_

## Key Features

- **Authentication & Persistent Sessions:** Email/password sign-up and login powered by Supabase Auth with `AsyncStorage` session persistence and automatic user profile creation.
- **1-on-1 Direct Messages & Group Rooms:** Start private conversations with registered users (enforced via PostgreSQL Row Level Security) or create public group channels.
- **Real-Time Messaging & Live Previews:** Instant message delivery via PostgreSQL Change Data Capture (`postgres_changes`), with dynamic last-message and attachment previews on the chat list.
- **Live Presence & Typing Indicators:** Real-time active user counts (`"2 online"`) and low-latency `"is typing..."` header indicators powered by Supabase Realtime Presence and Broadcast channels.
- **Image & Document Sharing:** Upload gallery photos or documents (`PDF`, `DOCX`, `ZIP`, etc.) to Supabase Storage with inline image thumbnails, an in-app full-screen image viewer, and downloadable file cards.

## Tech Stack

- **Frontend:** React Native, Expo, React Navigation, Expo Vector Icons (`Ionicons`)
- **Native Media Modules:** `expo-image-picker`, `expo-document-picker`
- **Backend & Database:** Supabase (PostgreSQL, Row Level Security)
- **Real-Time Engine:** Supabase Realtime (`postgres_changes`, `presence`, `broadcast`)
- **Cloud File Storage:** Supabase Storage (`chat-attachments` bucket)

## Running Locally

1. Clone the repository:
   ```bash
   git clone [https://github.com/Maks-man-9/lets_talk_with_maks.git](https://github.com/Maks-man-9/lets_talk_with_maks.git)
   cd lets_talk_with_maks
   ```
