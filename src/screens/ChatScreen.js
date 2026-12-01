import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { supabase } from "../lib/supabase";

const base64ToUint8Array = (base64) => {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, "");
  const len = clean.length;
  let pad = 0;
  if (clean.endsWith("==")) pad = 2;
  else if (clean.endsWith("=")) pad = 1;

  const byteLength = (len * 3) / 4 - pad;
  const bytes = new Uint8Array(byteLength);
  let p = 0;

  for (let i = 0; i < len; i += 4) {
    const e1 = chars.indexOf(clean[i]);
    const e2 = chars.indexOf(clean[i + 1]);
    const e3 = chars.indexOf(clean[i + 2]);
    const e4 = chars.indexOf(clean[i + 3]);

    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (e3 !== -1 && clean[i + 2] !== "=") {
      bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    }
    if (e4 !== -1 && clean[i + 3] !== "=") {
      bytes[p++] = ((e3 & 3) << 6) | e4;
    }
  }
  return bytes;
};

export default function ChatScreen({ route, navigation }) {
  const { chat } = route.params;
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState("");
  const [currentUser, setCurrentUser] = useState(null);
  const [senderName, setSenderName] = useState("User");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attachModalVisible, setAttachModalVisible] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState(null);

  const [onlineCount, setOnlineCount] = useState(1);
  const [typingUsers, setTypingUsers] = useState({});

  const flatListRef = useRef(null);
  const channelRef = useRef(null);
  const userInfoRef = useRef({ id: null, name: "User" });
  const typingTimeoutRef = useRef(null);
  const isTypingRef = useRef(false);

  useLayoutEffect(() => {
    const activeTypers = Object.values(typingUsers);
    let subtitle = `${onlineCount} online`;

    if (activeTypers.length === 1) {
      subtitle = `${activeTypers[0]} is typing...`;
    } else if (activeTypers.length > 1) {
      subtitle = `${activeTypers.length} people are typing...`;
    }

    navigation.setOptions({
      headerTitle: () => (
        <View>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {chat.name}
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      ),
    });
  }, [navigation, chat.name, onlineCount, typingUsers]);

  useEffect(() => {
    let activeChannel;

    const setupChat = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      let resolvedName = "Maks";
      if (user) {
        setCurrentUser(user);
        const { data: profile } = await supabase
          .from("profiles")
          .select("username")
          .eq("id", user.id)
          .single();

        resolvedName =
          profile?.username ||
          user.user_metadata?.username ||
          user.email?.split("@")[0] ||
          "Maks";

        setSenderName(resolvedName);
        userInfoRef.current = { id: user.id, name: resolvedName };
      }

      const { data: history, error } = await supabase
        .from("messages")
        .select("*")
        .eq("room_id", chat.id)
        .order("created_at", { ascending: true });

      if (error) {
        Alert.alert("Error loading messages", error.message);
      } else {
        setMessages(history || []);
      }
      setLoading(false);

      activeChannel = supabase.channel(`room:${chat.id}`, {
        config: {
          presence: {
            key: user?.id || `anon-${Date.now()}`,
          },
        },
      });

      activeChannel
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "messages",
            filter: `room_id=eq.${chat.id}`,
          },
          (payload) => {
            setMessages((prev) => {
              if (prev.some((m) => m.id === payload.new.id)) return prev;
              return [...prev, payload.new];
            });
          },
        )
        .on("presence", { event: "sync" }, () => {
          const state = activeChannel.presenceState();
          const count = Object.keys(state).length;
          setOnlineCount(count > 0 ? count : 1);
        })
        .on("broadcast", { event: "typing" }, ({ payload }) => {
          if (!payload || payload.userId === userInfoRef.current.id) return;

          setTypingUsers((prev) => {
            const updated = { ...prev };
            if (payload.isTyping) {
              updated[payload.userId] = payload.username;
            } else {
              delete updated[payload.userId];
            }
            return updated;
          });
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED" && user) {
            await activeChannel.track({
              user_id: user.id,
              username: resolvedName,
              online_at: new Date().toISOString(),
            });
          }
        });

      channelRef.current = activeChannel;
    };

    setupChat();

    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (activeChannel) {
        activeChannel.untrack();
        supabase.removeChannel(activeChannel);
      }
    };
  }, [chat.id]);

  const broadcastTyping = (typingState) => {
    if (!channelRef.current || !userInfoRef.current.id) return;
    if (isTypingRef.current === typingState) return;

    isTypingRef.current = typingState;
    channelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: {
        userId: userInfoRef.current.id,
        username: userInfoRef.current.name,
        isTyping: typingState,
      },
    });
  };

  const handleTextChange = (text) => {
    setInputText(text);

    if (text.trim().length > 0) {
      broadcastTyping(true);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        broadcastTyping(false);
      }, 2000);
    } else {
      broadcastTyping(false);
    }
  };

  const uploadAndSendAttachment = async ({
    uri,
    base64,
    fileName,
    mimeType,
    type,
  }) => {
    if (!currentUser) return;
    setUploading(true);

    try {
      const safeName = (fileName || `file_${Date.now()}`).replace(
        /[^a-zA-Z0-9._-]/g,
        "_",
      );
      const filePath = `${chat.id}/${Date.now()}_${safeName}`;

      if (base64) {
        const fileBytes = base64ToUint8Array(base64);
        const { error: uploadError } = await supabase.storage
          .from("chat-attachments")
          .upload(filePath, fileBytes, {
            contentType: mimeType || "image/jpeg",
            upsert: false,
          });
        if (uploadError) throw uploadError;
      } else if (Platform.OS === "web") {
        const response = await fetch(uri);
        const blob = await response.blob();
        const { error: uploadError } = await supabase.storage
          .from("chat-attachments")
          .upload(filePath, blob, {
            contentType: mimeType || "application/octet-stream",
            upsert: false,
          });
        if (uploadError) throw uploadError;
      } else {
        const formData = new FormData();
        formData.append("file", {
          uri,
          name: safeName,
          type: mimeType || "application/octet-stream",
        });
        const { error: uploadError } = await supabase.storage
          .from("chat-attachments")
          .upload(filePath, formData, {
            upsert: false,
          });
        if (uploadError) throw uploadError;
      }

      const { data: publicData } = supabase.storage
        .from("chat-attachments")
        .getPublicUrl(filePath);

      const caption = inputText.trim();
      setInputText("");

      const { data: newMsg, error: msgError } = await supabase
        .from("messages")
        .insert({
          room_id: chat.id,
          sender_id: currentUser.id,
          sender_name: senderName,
          content: caption,
          attachment_url: publicData.publicUrl,
          attachment_type: type,
          attachment_name: fileName || safeName,
        })
        .select()
        .single();

      if (msgError) throw msgError;

      if (newMsg) {
        setMessages((prev) =>
          prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg],
        );
      }
    } catch (error) {
      Alert.alert("Upload Failed", error.message);
    } finally {
      setUploading(false);
    }
  };

  const handlePickImage = async () => {
    setAttachModalVisible(false);

    if (Platform.OS !== "web") {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Permission Needed",
          "Please allow photo library access to send images.",
        );
        return;
      }
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.75,
      base64: true,
    });

    if (!result.canceled && result.assets?.length > 0) {
      const asset = result.assets[0];
      await uploadAndSendAttachment({
        uri: asset.uri,
        base64: asset.base64,
        fileName: asset.fileName || `photo_${Date.now()}.jpg`,
        mimeType: asset.mimeType || "image/jpeg",
        type: "image",
      });
    }
  };

  const handlePickDocument = async () => {
    setAttachModalVisible(false);

    const result = await DocumentPicker.getDocumentAsync({
      type: "*/*",
      copyToCacheDirectory: true,
    });

    if (!result.canceled && result.assets?.length > 0) {
      const asset = result.assets[0];
      await uploadAndSendAttachment({
        uri: asset.uri,
        fileName: asset.name,
        mimeType: asset.mimeType || "application/octet-stream",
        type: "file",
      });
    }
  };

  const handleSend = async () => {
    const trimmed = inputText.trim();
    if (!trimmed || !currentUser || sending) return;

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    broadcastTyping(false);

    setInputText("");
    setSending(true);

    const { data, error } = await supabase
      .from("messages")
      .insert({
        room_id: chat.id,
        sender_id: currentUser.id,
        sender_name: senderName,
        content: trimmed,
      })
      .select()
      .single();

    setSending(false);

    if (error) {
      Alert.alert("Send Failed", error.message);
      setInputText(trimmed);
      return;
    }

    if (data) {
      setMessages((prev) =>
        prev.some((m) => m.id === data.id) ? prev : [...prev, data],
      );
    }
  };

  const renderMessage = ({ item }) => {
    const isMe = item.sender_id === currentUser?.id;
    const timeLabel = new Date(item.created_at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    return (
      <View
        style={[
          styles.bubbleWrapper,
          isMe ? styles.myWrapper : styles.theirWrapper,
        ]}
      >
        <View
          style={[styles.bubble, isMe ? styles.myBubble : styles.theirBubble]}
        >
          {!isMe && <Text style={styles.senderName}>{item.sender_name}</Text>}

          {item.attachment_type === "image" && item.attachment_url && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setPreviewImageUrl(item.attachment_url)}
            >
              <Image
                source={{ uri: item.attachment_url }}
                style={styles.chatImage}
                resizeMode="cover"
              />
            </TouchableOpacity>
          )}

          {item.attachment_type === "file" && item.attachment_url && (
            <TouchableOpacity
              style={[styles.fileCard, isMe && styles.myFileCard]}
              onPress={() => Linking.openURL(item.attachment_url)}
            >
              <View
                style={[
                  styles.fileIconCircle,
                  isMe && { backgroundColor: "#00D4FF" },
                ]}
              >
                <Ionicons
                  name="document-text"
                  size={22}
                  color={isMe ? "#12163A" : "#fff"}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[styles.fileName, isMe && { color: "#fff" }]}
                  numberOfLines={1}
                >
                  {item.attachment_name || "Attachment"}
                </Text>
                <Text style={[styles.fileHint, isMe && { color: "#00D4FF" }]}>
                  Tap to open / download
                </Text>
              </View>
            </TouchableOpacity>
          )}

          {!!item.content && (
            <Text style={[styles.messageText, isMe && styles.myMessageText]}>
              {item.content}
            </Text>
          )}

          <View style={styles.metaRow}>
            <Text style={[styles.timeText, isMe && styles.myTimeText]}>
              {timeLabel}
            </Text>
            {isMe && (
              <Ionicons
                name="checkmark-done"
                size={15}
                color="#00D4FF"
                style={styles.checkIcon}
              />
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 80}
    >
      {loading ? (
        <ActivityIndicator
          size="large"
          color="#7C3AED"
          style={{ marginTop: 40, flex: 1 }}
        />
      ) : (
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContent}
          onContentSizeChange={() =>
            flatListRef.current?.scrollToEnd({ animated: true })
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>
                No messages in {chat.name} yet. Send a message, photo, or file!
              </Text>
            </View>
          }
        />
      )}

      {uploading && (
        <View style={styles.uploadingBar}>
          <ActivityIndicator size="small" color="#7C3AED" />
          <Text style={styles.uploadingText}>Uploading attachment...</Text>
        </View>
      )}

      {/* Bottom Input Bar */}
      <View style={styles.inputBar}>
        <TouchableOpacity
          style={styles.attachButton}
          onPress={() => setAttachModalVisible(true)}
          disabled={uploading}
        >
          <Ionicons name="attach" size={24} color="#7C3AED" />
        </TouchableOpacity>

        <TextInput
          style={styles.input}
          placeholder="Write a message..."
          placeholderTextColor="#8e8e93"
          value={inputText}
          onChangeText={handleTextChange}
          multiline
        />

        <TouchableOpacity
          style={[
            styles.sendButton,
            (!inputText.trim() || sending || uploading) &&
              styles.sendButtonDisabled,
          ]}
          onPress={handleSend}
          disabled={!inputText.trim() || sending || uploading}
        >
          <Ionicons name="send" size={19} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Full-Screen In-App Image Viewer Modal */}
      <Modal
        visible={!!previewImageUrl}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImageUrl(null)}
      >
        <View style={styles.fullImageBackdrop}>
          <View style={styles.fullImageHeader}>
            <TouchableOpacity
              style={styles.fullImageBtn}
              onPress={() => setPreviewImageUrl(null)}
            >
              <Ionicons name="close" size={28} color="#fff" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.fullImageBtn}
              onPress={() =>
                previewImageUrl && Linking.openURL(previewImageUrl)
              }
            >
              <Ionicons name="open-outline" size={24} color="#fff" />
            </TouchableOpacity>
          </View>

          {previewImageUrl && (
            <Image
              source={{ uri: previewImageUrl }}
              style={styles.fullImage}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>

      {/* Cross-Platform Attachment Sheet */}
      <Modal
        visible={attachModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAttachModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setAttachModalVisible(false)}
        >
          <View style={styles.attachSheet}>
            <Text style={styles.attachSheetTitle}>Share Attachment</Text>

            <TouchableOpacity
              style={styles.attachOption}
              onPress={handlePickImage}
            >
              <View
                style={[
                  styles.attachOptionIcon,
                  { backgroundColor: "#7C3AED" },
                ]}
              >
                <Ionicons name="image" size={22} color="#fff" />
              </View>
              <View>
                <Text style={styles.attachOptionTitle}>Photo from Gallery</Text>
                <Text style={styles.attachOptionSub}>
                  Send JPG, PNG, or WebP images
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.attachOption}
              onPress={handlePickDocument}
            >
              <View
                style={[
                  styles.attachOptionIcon,
                  { backgroundColor: "#00B4D8" },
                ]}
              >
                <Ionicons name="document-text" size={22} color="#fff" />
              </View>
              <View>
                <Text style={styles.attachOptionTitle}>Document / File</Text>
                <Text style={styles.attachOptionSub}>
                  Send PDF, ZIP, DOCX, or any file
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.attachCancelBtn}
              onPress={() => setAttachModalVisible(false)}
            >
              <Text style={styles.attachCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  headerTitle: {
    color: "#fff",
    fontSize: 17,
    fontWeight: "bold",
  },
  headerSubtitle: {
    color: "#00D4FF",
    fontSize: 12,
    fontWeight: "600",
  },
  container: {
    flex: 1,
    backgroundColor: "#F3EEFF",
  },
  listContent: {
    padding: 12,
    paddingBottom: 16,
  },
  emptyBox: {
    alignItems: "center",
    marginTop: 40,
  },
  emptyText: {
    backgroundColor: "#FFFFFF",
    color: "#4B5563",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    fontSize: 13,
    borderWidth: 1,
    borderColor: "#E9D5FF",
  },
  bubbleWrapper: {
    marginBottom: 8,
    flexDirection: "row",
  },
  myWrapper: {
    justifyContent: "flex-end",
  },
  theirWrapper: {
    justifyContent: "flex-start",
  },
  bubble: {
    maxWidth: "78%",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 18,
    elevation: 1,
  },
  myBubble: {
    backgroundColor: "#7C3AED",
    borderBottomRightRadius: 4,
  },
  theirBubble: {
    backgroundColor: "#FFFFFF",
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: "#E9D5FF",
  },
  senderName: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#7C3AED",
    marginBottom: 4,
  },
  chatImage: {
    width: 220,
    height: 170,
    borderRadius: 12,
    marginBottom: 4,
    backgroundColor: "#EDE9FE",
  },
  fileCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F5F3FF",
    borderRadius: 12,
    padding: 8,
    marginBottom: 4,
    minWidth: 190,
  },
  myFileCard: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  fileIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#7C3AED",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  fileName: {
    fontSize: 14,
    fontWeight: "600",
    color: "#12163A",
  },
  fileHint: {
    fontSize: 11,
    color: "#7C3AED",
    marginTop: 2,
  },
  messageText: {
    fontSize: 15,
    color: "#111827",
    lineHeight: 20,
    paddingHorizontal: 2,
  },
  myMessageText: {
    color: "#FFFFFF",
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    marginTop: 4,
  },
  timeText: {
    fontSize: 11,
    color: "#6B7280",
  },
  myTimeText: {
    color: "#E9D5FF",
  },
  checkIcon: {
    marginLeft: 4,
  },
  uploadingBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: "#EDE9FE",
  },
  uploadingText: {
    marginLeft: 8,
    fontSize: 13,
    color: "#7C3AED",
    fontWeight: "600",
  },
  inputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: "#fff",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "#EDE9FE",
  },
  attachButton: {
    width: 40,
    height: 42,
    borderRadius: 14,
    backgroundColor: "#F3EEFF",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 8,
  },
  input: {
    flex: 1,
    maxHeight: 100,
    backgroundColor: "#F5F3FF",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    color: "#111",
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 15,
    backgroundColor: "#7C3AED",
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 8,
  },
  sendButtonDisabled: {
    backgroundColor: "#C4B5FD",
  },
  fullImageBackdrop: {
    flex: 1,
    backgroundColor: "rgba(6, 10, 31, 0.96)",
    justifyContent: "center",
    alignItems: "center",
  },
  fullImageHeader: {
    position: "absolute",
    top: 40,
    left: 16,
    right: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    zIndex: 10,
  },
  fullImageBtn: {
    padding: 8,
    backgroundColor: "rgba(124, 58, 237, 0.45)",
    borderRadius: 20,
  },
  fullImage: {
    width: "100%",
    height: "80%",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(6, 10, 31, 0.55)",
    justifyContent: "flex-end",
  },
  attachSheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  attachSheetTitle: {
    fontSize: 17,
    fontWeight: "bold",
    color: "#12163A",
    marginBottom: 16,
  },
  attachOption: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F3EEFF",
  },
  attachOptionIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  attachOptionTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#12163A",
  },
  attachOptionSub: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
  attachCancelBtn: {
    marginTop: 14,
    paddingVertical: 10,
    alignItems: "center",
  },
  attachCancelText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#6B7280",
  },
});
