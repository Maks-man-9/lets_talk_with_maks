import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Alert,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";

const AVATAR_COLORS = [
  "#7C3AED",
  "#00B4D8",
  "#9333EA",
  "#EC4899",
  "#6366F1",
  "#10B981",
];

const getAvatarColor = (name = "User") => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

const getInitials = (name = "U") => {
  const words = name.trim().split(" ");
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
};

export default function ChatListScreen({ navigation }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [profilesMap, setProfilesMap] = useState({});
  const [rooms, setRooms] = useState([]);
  const [lastMessages, setLastMessages] = useState({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [modalVisible, setModalVisible] = useState(false);
  const [modalTab, setModalTab] = useState("dm");
  const [newRoomName, setNewRoomName] = useState("");
  const [creating, setCreating] = useState(false);

  const loadChatData = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return;
    setCurrentUser(user);

    const { data: profilesData } = await supabase
      .from("profiles")
      .select("id, username, avatar_color");

    const pMap = {};
    (profilesData || []).forEach((p) => {
      pMap[p.id] = p;
    });
    setProfilesMap(pMap);

    const { data: roomsData, error: roomsError } = await supabase
      .from("rooms")
      .select("*")
      .order("created_at", { ascending: false });

    if (roomsError) {
      Alert.alert("Error loading chats", roomsError.message);
      setLoading(false);
      return;
    }

    const { data: recentMsgs } = await supabase
      .from("messages")
      .select(
        "room_id, content, sender_name, attachment_type, attachment_name, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(150);

    const latestMap = {};
    (recentMsgs || []).forEach((msg) => {
      if (!latestMap[msg.room_id]) {
        latestMap[msg.room_id] = msg;
      }
    });

    setLastMessages(latestMap);
    setRooms(roomsData || []);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadChatData();
    }, [loadChatData]),
  );

  useEffect(() => {
    const channel = supabase
      .channel("chatlist-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "rooms" },
        () => {
          loadChatData();
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (payload) => {
          const newMsg = payload.new;
          setLastMessages((prev) => ({
            ...prev,
            [newMsg.room_id]: newMsg,
          }));
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadChatData]);

  const getRoomDisplayInfo = (room) => {
    if (!room.is_group && Array.isArray(room.participants) && currentUser) {
      const otherId = room.participants.find((id) => id !== currentUser.id);
      const otherProfile = profilesMap[otherId];
      const name = otherProfile?.username || "Private Chat";
      return {
        name,
        color: otherProfile?.avatar_color || getAvatarColor(name),
        isDM: true,
      };
    }
    return {
      name: room.name,
      color: getAvatarColor(room.name),
      isDM: false,
    };
  };

  const handleStartDM = async (targetUser) => {
    if (!currentUser || creating) return;

    const dmKey = [currentUser.id, targetUser.id].sort().join("_");
    const existing = rooms.find((r) => r.dm_key === dmKey);

    if (existing) {
      setModalVisible(false);
      navigation.navigate("Chat", {
        chat: { ...existing, name: targetUser.username },
      });
      return;
    }

    setCreating(true);
    const myName = profilesMap[currentUser.id]?.username || "User";
    const { data, error } = await supabase
      .from("rooms")
      .insert({
        name: `${myName} & ${targetUser.username}`,
        is_group: false,
        dm_key: dmKey,
        participants: [currentUser.id, targetUser.id],
      })
      .select()
      .single();

    setCreating(false);

    if (error) {
      Alert.alert("Could not start chat", error.message);
      return;
    }

    if (data) {
      setRooms((prev) =>
        prev.some((r) => r.id === data.id) ? prev : [data, ...prev],
      );
      setModalVisible(false);
      navigation.navigate("Chat", {
        chat: { ...data, name: targetUser.username },
      });
    }
  };

  const handleCreateGroup = async () => {
    const trimmed = newRoomName.trim();
    if (!trimmed || creating) return;

    setCreating(true);
    const { data, error } = await supabase
      .from("rooms")
      .insert({ name: trimmed, is_group: true })
      .select()
      .single();

    setCreating(false);

    if (error) {
      Alert.alert("Could not create group", error.message);
      return;
    }

    if (data) {
      setRooms((prev) =>
        prev.some((r) => r.id === data.id) ? prev : [data, ...prev],
      );
      setNewRoomName("");
      setModalVisible(false);
      navigation.navigate("Chat", { chat: data });
    }
  };

  const sortedAndFilteredRooms = [...rooms]
    .sort((a, b) => {
      const timeA = new Date(
        lastMessages[a.id]?.created_at || a.created_at,
      ).getTime();
      const timeB = new Date(
        lastMessages[b.id]?.created_at || b.created_at,
      ).getTime();
      return timeB - timeA;
    })
    .filter((room) => {
      const { name } = getRoomDisplayInfo(room);
      return name.toLowerCase().includes(search.toLowerCase());
    });

  const otherUsers = Object.values(profilesMap).filter(
    (p) => p.id !== currentUser?.id,
  );

  const renderChatItem = ({ item }) => {
    const { name, color, isDM } = getRoomDisplayInfo(item);
    const initials = getInitials(name);
    const lastMsg = lastMessages[item.id];

    const timeSource = lastMsg?.created_at || item.created_at;
    const timeLabel = new Date(timeSource).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    let displayContent = lastMsg?.content || "";
    if (!displayContent && lastMsg?.attachment_type) {
      displayContent =
        lastMsg.attachment_type === "image"
          ? "📷 Photo"
          : `📎 ${lastMsg.attachment_name || "Attachment"}`;
    }

    const previewText = lastMsg
      ? isDM
        ? displayContent
        : `${lastMsg.sender_name}: ${displayContent}`
      : isDM
        ? "Start a private conversation"
        : "No messages yet";

    return (
      <TouchableOpacity
        style={styles.chatRow}
        onPress={() => navigation.navigate("Chat", { chat: { ...item, name } })}
      >
        <View style={[styles.avatar, { backgroundColor: color }]}>
          <Text style={styles.avatarText}>{initials}</Text>
          {isDM && <View style={styles.onlineDot} />}
        </View>

        <View style={styles.chatContent}>
          <View style={styles.topRow}>
            <View style={styles.nameRow}>
              {!isDM && (
                <Ionicons
                  name="people"
                  size={15}
                  color="#7C3AED"
                  style={{ marginRight: 5 }}
                />
              )}
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
            </View>
            <Text style={styles.time}>{timeLabel}</Text>
          </View>

          <View style={styles.bottomRow}>
            <Text style={styles.lastMessage} numberOfLines={1}>
              {previewText}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <Ionicons
          name="search"
          size={18}
          color="#7C3AED"
          style={styles.searchIcon}
        />
        <TextInput
          style={styles.searchInput}
          placeholder="Search chats..."
          placeholderTextColor="#8e8e93"
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {loading ? (
        <ActivityIndicator
          size="large"
          color="#7C3AED"
          style={{ marginTop: 40 }}
        />
      ) : (
        <FlatList
          data={sortedAndFilteredRooms}
          keyExtractor={(item) => item.id}
          renderItem={renderChatItem}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              No chats found. Tap the + button to start one!
            </Text>
          }
        />
      )}

      {/* Floating New Chat Button (Squircle Neon Purple) */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() => {
          setModalTab("dm");
          setModalVisible(true);
        }}
      >
        <Ionicons name="chatbubble-ellipses" size={24} color="#fff" />
      </TouchableOpacity>

      {/* New DM / Group Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.tabRow}>
              <TouchableOpacity
                style={[
                  styles.tabBtn,
                  modalTab === "dm" && styles.tabBtnActive,
                ]}
                onPress={() => setModalTab("dm")}
              >
                <Text
                  style={[
                    styles.tabText,
                    modalTab === "dm" && styles.tabTextActive,
                  ]}
                >
                  Direct Message
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.tabBtn,
                  modalTab === "group" && styles.tabBtnActive,
                ]}
                onPress={() => setModalTab("group")}
              >
                <Text
                  style={[
                    styles.tabText,
                    modalTab === "group" && styles.tabTextActive,
                  ]}
                >
                  New Group
                </Text>
              </TouchableOpacity>
            </View>

            {modalTab === "dm" ? (
              <View style={{ maxHeight: 260 }}>
                <Text style={styles.modalSub}>
                  Select a user to message privately:
                </Text>
                {otherUsers.length === 0 ? (
                  <Text style={styles.noUsersText}>
                    No other users found yet. Register a second test account to
                    test 1-on-1 DMs!
                  </Text>
                ) : (
                  <FlatList
                    data={otherUsers}
                    keyExtractor={(u) => u.id}
                    renderItem={({ item: user }) => (
                      <TouchableOpacity
                        style={styles.userPickRow}
                        onPress={() => handleStartDM(user)}
                        disabled={creating}
                      >
                        <View
                          style={[
                            styles.smallAvatar,
                            {
                              backgroundColor:
                                user.avatar_color ||
                                getAvatarColor(user.username),
                            },
                          ]}
                        >
                          <Text style={styles.smallAvatarText}>
                            {getInitials(user.username)}
                          </Text>
                        </View>
                        <Text style={styles.userPickName}>{user.username}</Text>
                        <Ionicons
                          name="arrow-forward-circle"
                          size={22}
                          color="#7C3AED"
                        />
                      </TouchableOpacity>
                    )}
                  />
                )}
              </View>
            ) : (
              <View>
                <Text style={styles.modalSub}>Create a public group room:</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Enter group name..."
                  placeholderTextColor="#8e8e93"
                  value={newRoomName}
                  onChangeText={setNewRoomName}
                  autoFocus
                />
                <TouchableOpacity
                  style={styles.createBtn}
                  onPress={handleCreateGroup}
                  disabled={creating}
                >
                  <Text style={styles.createText}>
                    {creating ? "Creating..." : "Create Group"}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={styles.closeModalBtn}
              onPress={() => setModalVisible(false)}
            >
              <Text style={styles.cancelText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#FAF8FF" },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFEAFF",
    margin: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    height: 42,
  },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, fontSize: 15, color: "#111" },
  chatRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 13,
    backgroundColor: "#FFFFFF",
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  avatarText: { color: "#fff", fontSize: 18, fontWeight: "bold" },
  onlineDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#10B981",
    borderWidth: 2,
    borderColor: "#fff",
    position: "absolute",
    bottom: -2,
    right: -2,
  },
  chatContent: { flex: 1 },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 8,
  },
  name: { fontSize: 16, fontWeight: "700", color: "#12163A", flexShrink: 1 },
  time: { fontSize: 12, color: "#7C3AED", fontWeight: "500" },
  bottomRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  lastMessage: { fontSize: 14, color: "#6B7280", flex: 1, marginRight: 8 },
  separator: { height: 1, backgroundColor: "#F3EEFF", marginLeft: 80 },
  emptyText: {
    textAlign: "center",
    color: "#6B7280",
    marginTop: 40,
    fontSize: 15,
  },
  fab: {
    position: "absolute",
    right: 20,
    bottom: 24,
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: "#7C3AED",
    justifyContent: "center",
    alignItems: "center",
    elevation: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(6, 10, 31, 0.6)",
    justifyContent: "center",
    padding: 22,
  },
  modalCard: {
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 18,
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: "#F3EEFF",
    borderRadius: 12,
    padding: 3,
    marginBottom: 14,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
  },
  tabBtnActive: {
    backgroundColor: "#7C3AED",
  },
  tabText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#6B7280",
  },
  tabTextActive: {
    color: "#fff",
  },
  modalSub: {
    fontSize: 13,
    color: "#6B7280",
    marginBottom: 10,
  },
  noUsersText: {
    fontSize: 14,
    color: "#6B7280",
    textAlign: "center",
    paddingVertical: 20,
  },
  userPickRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F3EEFF",
  },
  smallAvatar: {
    width: 38,
    height: 38,
    borderRadius: 13,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  smallAvatarText: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: 14,
  },
  userPickName: {
    flex: 1,
    fontSize: 16,
    fontWeight: "600",
    color: "#12163A",
  },
  modalInput: {
    backgroundColor: "#F5F3FF",
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
    fontSize: 15,
    color: "#111",
    marginBottom: 14,
  },
  createBtn: {
    backgroundColor: "#7C3AED",
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  createText: { color: "#fff", fontSize: 15, fontWeight: "bold" },
  closeModalBtn: {
    marginTop: 14,
    alignItems: "center",
    paddingVertical: 6,
  },
  cancelText: { color: "#6B7280", fontSize: 15, fontWeight: "600" },
});
