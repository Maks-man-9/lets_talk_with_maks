import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Image,
} from "react-native";
import { supabase } from "../lib/supabase";

const AVATAR_COLORS = [
  "#7C3AED",
  "#00B4D8",
  "#9333EA",
  "#EC4899",
  "#6366F1",
  "#10B981",
];

export default function AuthScreen() {
  const [isSignUp, setIsSignUp] = useState(true);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleAuth = async () => {
    const cleanEmail = email.trim();
    const cleanUsername = username.trim();

    if (!cleanEmail || !password) {
      Alert.alert("Missing Fields", "Please enter your email and password.");
      return;
    }

    if (isSignUp && !cleanUsername) {
      Alert.alert("Missing Name", "Please enter a display name.");
      return;
    }

    if (password.length < 6) {
      Alert.alert("Weak Password", "Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { username: cleanUsername },
          },
        });

        if (error) throw error;

        if (data.user) {
          const randomColor =
            AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
          await supabase.from("profiles").upsert({
            id: data.user.id,
            username: cleanUsername,
            avatar_color: randomColor,
          });
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (error) throw error;
      }
    } catch (error) {
      Alert.alert("Authentication Error", error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      {/* Seamless Neon Logo Header */}
      <View style={styles.brandHeader}>
        <Image
          source={require("../../assets/logo.png")}
          style={styles.logoImage}
          resizeMode="contain"
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>
          {isSignUp ? "Create Your Account" : "Welcome Back"}
        </Text>
        <Text style={styles.subtitle}>
          {isSignUp
            ? "Join Let’s Talk with Maks to connect, chat, and share"
            : "Sign in to continue your conversations"}
        </Text>

        {isSignUp && (
          <TextInput
            style={styles.input}
            placeholder="Display Name (e.g. Maks)"
            placeholderTextColor="#8e8e93"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="words"
          />
        )}

        <TextInput
          style={styles.input}
          placeholder="Email Address"
          placeholderTextColor="#8e8e93"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <TextInput
          style={styles.input}
          placeholder="Password (min 6 characters)"
          placeholderTextColor="#8e8e93"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />

        <TouchableOpacity
          style={styles.button}
          onPress={handleAuth}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>
              {isSignUp ? "Get Started" : "Sign In"}
            </Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.switchRow}
          onPress={() => setIsSignUp(!isSignUp)}
        >
          <Text style={styles.switchText}>
            {isSignUp
              ? "Already have an account? Sign In"
              : "Don't have an account? Sign Up"}
          </Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#060A1F",
    justifyContent: "center",
    padding: 20,
  },
  brandHeader: {
    alignItems: "center",
    marginBottom: 16,
  },
  logoImage: {
    width: 145,
    height: 145,
    borderRadius: 32,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 22,
    padding: 24,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E9D5FF",
    elevation: 6,
  },
  title: {
    fontSize: 21,
    fontWeight: "bold",
    color: "#12163A",
  },
  subtitle: {
    fontSize: 13,
    color: "#6b7280",
    textAlign: "center",
    marginTop: 4,
    marginBottom: 18,
  },
  input: {
    width: "100%",
    height: 48,
    backgroundColor: "#F5F3FF",
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    color: "#111",
    borderWidth: 1,
    borderColor: "#EDE9FE",
    marginBottom: 12,
  },
  button: {
    width: "100%",
    height: 48,
    backgroundColor: "#7C3AED",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 6,
    elevation: 2,
  },
  buttonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "bold",
  },
  switchRow: {
    marginTop: 18,
  },
  switchText: {
    color: "#7C3AED",
    fontSize: 14,
    fontWeight: "600",
  },
});
