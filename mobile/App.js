import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import Constants from "expo-constants";

const API_URL = process.env.EXPO_PUBLIC_API_URL || Constants.expoConfig?.extra?.apiUrl || "http://localhost:3000";
const FACILITY_SLUG = process.env.EXPO_PUBLIC_FACILITY_SLUG || Constants.expoConfig?.extra?.facilitySlug || "demo-gym";
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || Constants.expoConfig?.extra?.supabaseKey || "";

function formatTime(minute) {
  const hour = Math.floor(minute / 60);
  const min = minute % 60;
  return `${hour % 12 || 12}:${String(min).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}

function localISO() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export default function App() {
  const [profile, setProfile] = useState(null);
  const [sports, setSports] = useState([]);
  const [sportId, setSportId] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [selected, setSelected] = useState(null);
  const [durationSlots, setDurationSlots] = useState(1);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  const date = useMemo(() => localISO(), []);

  async function request(path, options = {}) {
    if (API_URL.includes("supabase.co")) {
      const headers = {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json"
      };
      const facilityResponse = await fetch(
        `${API_URL}/rest/v1/facilities?select=id,name,address,timezone,currency,primary_color,accent_color&slug=eq.${FACILITY_SLUG}`,
        { headers }
      );
      const facilityRows = await facilityResponse.json();
      if (!facilityResponse.ok) throw new Error(facilityRows.message || "Unable to load facility");
      const facility = facilityRows[0];
      if (!facility) throw new Error("Facility not found");

      if (path.endsWith("/profile")) {
        return facility;
      }

      if (path.endsWith("/sports")) {
        const response = await fetch(
          `${API_URL}/rest/v1/sports?select=id,name,icon&facility_id=eq.${facility.id}&active=eq.true&order=name`,
          { headers }
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to load sports");
        return data;
      }

      if (path.includes("/availability")) {
        const query = new URL(path, "https://sportora.local");
        const sportId = query.searchParams.get("sportId");
        const date = query.searchParams.get("date");
        const [resourceResponse, reservationResponse] = await Promise.all([
          fetch(
            `${API_URL}/rest/v1/resources?select=id,name,surface,capacity,price_cents,duration_minutes&facility_id=eq.${facility.id}&sport_id=eq.${sportId}&active=eq.true&order=name`,
            { headers }
          ),
          fetch(
            `${API_URL}/rest/v1/demo_reservations?select=resource_name,start_minute,duration_minutes&booking_date=eq.${date}`,
            { headers }
          )
        ]);
        const resources = await resourceResponse.json();
        const reservations = await reservationResponse.json();
        if (!resourceResponse.ok) throw new Error(resources.message || "Unable to load resources");
        if (!reservationResponse.ok) throw new Error(reservations.message || "Unable to load reservations");
        const slots = [];
        for (let minute = 540; minute + 60 <= 1380; minute += 60) {
          slots.push({
            minute,
            resources: resources.map(resource => ({
              ...resource,
              price: `$${(resource.price_cents / 100).toFixed(2)}`,
              available: !reservations.some(row =>
                row.resource_name === resource.name &&
                row.start_minute < minute + 60 &&
                row.start_minute + row.duration_minutes > minute
              )
            }))
          });
        }
        return { date, slotMinutes: 60, slots };
      }

      if (path.endsWith("/reservations") && options.method === "POST") {
        const body = JSON.parse(options.body);
        const resourceResponse = await fetch(
          `${API_URL}/rest/v1/resources?select=name&id=eq.${body.resourceId}`,
          { headers }
        );
        const resourceRows = await resourceResponse.json();
        if (!resourceResponse.ok) throw new Error(resourceRows.message || "Unable to load resource");
        const response = await fetch(`${API_URL}/rest/v1/demo_reservations`, {
          method: "POST",
          headers: { ...headers, Prefer: "return=minimal" },
          body: JSON.stringify({
            resource_name: resourceRows[0]?.name,
            booking_date: body.date,
            start_minute: body.minute,
            duration_minutes: body.durationMinutes,
            customer_name: body.name,
            customer_email: body.email
          })
        });
        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.message || "Unable to save reservation");
        }
        return { message: "Reservation confirmed" };
      }
    }

    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  async function loadAvailability(selectedSportId = sportId) {
    if (!selectedSportId) return;
    setLoading(true);
    setSelected(null);
    try {
      const data = await request(`/api/f/${FACILITY_SLUG}/availability?date=${date}&sportId=${selectedSportId}`);
      setAvailability(data);
      setDurationSlots(1);
    } catch (error) {
      Alert.alert("Unable to load availability", error.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    (async () => {
      try {
        const [facility, sportList] = await Promise.all([
          request(`/api/f/${FACILITY_SLUG}/profile`),
          request(`/api/f/${FACILITY_SLUG}/sports`)
        ]);
        setProfile(facility);
        setSports(sportList);
        setSportId(sportList[0]?.id || null);
        if (sportList[0]?.id) {
          const data = await request(`/api/f/${FACILITY_SLUG}/availability?date=${date}&sportId=${sportList[0].id}`);
          setAvailability(data);
        }
      } catch (error) {
        Alert.alert("Connection error", error.message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function confirmBooking() {
    if (!name.trim() || !email.includes("@")) {
      Alert.alert("Complete your details", "Enter your name and a valid email address.");
      return;
    }
    try {
      await request(`/api/f/${FACILITY_SLUG}/reservations`, {
        method: "POST",
        body: JSON.stringify({
          resourceId: selected.resource.id,
          date,
          minute: selected.slot.minute,
          durationMinutes: durationSlots * (availability?.slotMinutes || 60),
          name,
          email,
          phone
        })
      });
      setModalVisible(false);
      setName("");
      setEmail("");
      setPhone("");
      Alert.alert("Reservation confirmed", "Your court is ready.");
      loadAvailability();
    } catch (error) {
      Alert.alert("Booking failed", error.message);
    }
  }

  const primary = profile?.primary_color || "#173f35";
  const accent = profile?.accent_color || "#d9f46f";

  function selectResource(slot, resource) {
    const startIndex = availability.slots.findIndex(item => item.minute === slot.minute);
    const requestedSlots = availability.slots.slice(startIndex, startIndex + durationSlots);
    const rangeAvailable = requestedSlots.length === durationSlots && requestedSlots.every(item =>
      item.resources.find(candidate => candidate.id === resource.id)?.available
    );
    if (!rangeAvailable) {
      Alert.alert("Duration unavailable", "Choose an earlier time or a shorter duration.");
      return;
    }
    setSelected({ slot, resource });
  }

  const totalCents = selected ? selected.resource.price_cents * durationSlots : 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: primary }]}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.header, { backgroundColor: primary }]}>
        <View style={styles.brand}><View style={[styles.brandMark, { backgroundColor: accent }]}><Text style={[styles.brandText, { color: primary }]}>S</Text></View><View><Text style={styles.brandName}>{profile?.name || "Sportora"}</Text><Text style={styles.brandSub}>Book your next game</Text></View></View>
        <View style={styles.avatar}><Text style={styles.avatarText}>YOU</Text></View>
      </View>
      <ScrollView style={styles.content} contentContainerStyle={styles.contentInner}>
        <Text style={styles.eyebrow}>LIVE AVAILABILITY</Text>
        <Text style={styles.title}>Find a space.{'\n'}Make it yours.</Text>
        <Text style={styles.description}>Choose a sport and reserve a time that works for you.</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sports}>
          {sports.map(sport => (
            <TouchableOpacity key={sport.id} style={[styles.sportChip, sportId === sport.id && { backgroundColor: accent }]} onPress={() => { setSportId(sport.id); loadAvailability(sport.id); }}>
              <Text style={[styles.sportText, sportId === sport.id && { color: primary }]}>{sport.name}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <View style={styles.durationSection}>
          <Text style={styles.durationLabel}>Duration</Text>
          <View style={styles.durationOptions}>
            {[1, 2, 3, 4].map(slots => (
              <TouchableOpacity key={slots} style={[styles.durationChip, durationSlots === slots && { backgroundColor: accent }]} onPress={() => { setDurationSlots(slots); setSelected(null); }}>
                <Text style={[styles.durationText, durationSlots === slots && { color: primary }]}>{slots}h</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        {loading ? <ActivityIndicator color={accent} size="large" style={styles.loader} /> : (
          <View style={styles.schedule}>
            <Text style={styles.scheduleTitle}>Today · {date}</Text>
            {availability?.slots.map(slot => (
              <View key={slot.minute} style={styles.timeRow}>
                <Text style={styles.time}>{formatTime(slot.minute)}</Text>
                <View style={styles.resources}>
                  {slot.resources.map(resource => (
                    <TouchableOpacity
                      key={resource.id}
                      disabled={!resource.available}
                      style={[
                        styles.resource,
                        !resource.available && styles.blocked,
                        selected?.resource.id === resource.id &&
                        slot.minute >= selected.slot.minute &&
                        slot.minute < selected.slot.minute + durationSlots * (availability?.slotMinutes || 60) &&
                        { backgroundColor: accent, borderColor: primary }
                      ]}
                      onPress={() => selectResource(slot, resource)}
                    >
                      <Text style={styles.resourceName}>{resource.name}</Text>
                      <Text style={styles.resourcePrice}>{resource.price}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      {selected && (
        <TouchableOpacity style={[styles.continue, { backgroundColor: accent }]} onPress={() => setModalVisible(true)}>
          <Text style={[styles.continueText, { color: primary }]}>Continue · ${(totalCents / 100).toFixed(2)}</Text>
        </TouchableOpacity>
      )}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modal}>
            <Text style={styles.modalEyebrow}>YOUR RESERVATION</Text>
            <Text style={styles.modalTitle}>Almost on court</Text>
            <View style={styles.summary}><Text style={styles.summaryName}>{selected?.resource.name}</Text><Text style={styles.summaryTime}>{formatTime(selected?.slot.minute || 0)}–{formatTime((selected?.slot.minute || 0) + durationSlots * (availability?.slotMinutes || 60))} · {date}</Text><Text style={styles.summaryPrice}>${(totalCents / 100).toFixed(2)}</Text></View>
            <TextInput style={styles.input} placeholder="Full name" value={name} onChangeText={setName} />
            <TextInput style={styles.input} placeholder="Email address" keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} />
            <TextInput style={styles.input} placeholder="Phone (optional)" keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
            <TouchableOpacity style={[styles.confirm, { backgroundColor: primary }]} onPress={confirmBooking}><Text style={styles.confirmText}>Confirm reservation</Text></TouchableOpacity>
            <TouchableOpacity style={styles.cancel} onPress={() => setModalVisible(false)}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { paddingHorizontal: 22, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brand: { flexDirection: "row", alignItems: "center", gap: 11 },
  brandMark: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  brandText: { fontSize: 19, fontWeight: "900" },
  brandName: { color: "#fff", fontSize: 15, fontWeight: "800" },
  brandSub: { color: "#9db3ab", fontSize: 11, marginTop: 2 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#173f35", fontSize: 9, fontWeight: "900" },
  content: { flex: 1, backgroundColor: "#f7f6f0" },
  contentInner: { padding: 28, paddingBottom: 110 },
  eyebrow: { color: "#74867f", fontSize: 10, fontWeight: "800", letterSpacing: 1.6, marginBottom: 10 },
  title: { color: "#10231d", fontSize: 38, lineHeight: 40, fontWeight: "900", letterSpacing: -1.7 },
  description: { color: "#65756f", fontSize: 14, lineHeight: 21, marginTop: 14, marginBottom: 25 },
  sports: { marginBottom: 24 },
  sportChip: { paddingHorizontal: 18, paddingVertical: 11, marginRight: 9, borderRadius: 999, backgroundColor: "#e6ebe7" },
  sportText: { color: "#52645d", fontSize: 13, fontWeight: "800" },
  durationSection: { marginBottom: 22 },
  durationLabel: { color: "#65756f", fontSize: 10, fontWeight: "800", letterSpacing: 1.2, marginBottom: 9 },
  durationOptions: { flexDirection: "row", gap: 8 },
  durationChip: { width: 48, height: 38, borderRadius: 9, backgroundColor: "#e6ebe7", alignItems: "center", justifyContent: "center" },
  durationText: { color: "#52645d", fontSize: 12, fontWeight: "800" },
  loader: { marginTop: 60 },
  schedule: { backgroundColor: "#fff", borderRadius: 18, padding: 18, borderWidth: 1, borderColor: "#dde3dd" },
  scheduleTitle: { color: "#10231d", fontSize: 15, fontWeight: "900", marginBottom: 14 },
  timeRow: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#edf0ed" },
  time: { color: "#74867f", fontSize: 11, fontWeight: "700", marginBottom: 8 },
  resources: { flexDirection: "row", gap: 8 },
  resource: { flex: 1, minHeight: 58, padding: 10, justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: "#dce2dc", backgroundColor: "#eff5f1" },
  blocked: { backgroundColor: "#ececea", opacity: .65 },
  resourceName: { color: "#10231d", fontSize: 11, fontWeight: "800" },
  resourcePrice: { color: "#65756f", fontSize: 10, marginTop: 5 },
  continue: { position: "absolute", left: 22, right: 22, bottom: 22, height: 56, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  continueText: { fontSize: 15, fontWeight: "900" },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#092018cc" },
  modal: { padding: 30, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: "#fff" },
  modalEyebrow: { color: "#74867f", fontSize: 10, fontWeight: "800", letterSpacing: 1.4 },
  modalTitle: { color: "#10231d", fontSize: 29, fontWeight: "900", marginTop: 8, marginBottom: 20 },
  summary: { padding: 16, borderRadius: 12, backgroundColor: "#f1f4f0", marginBottom: 18 },
  summaryName: { color: "#10231d", fontSize: 15, fontWeight: "900" },
  summaryTime: { color: "#65756f", fontSize: 12, marginTop: 6 },
  summaryPrice: { color: "#173f35", fontSize: 16, fontWeight: "900", marginTop: 12 },
  input: { height: 48, paddingHorizontal: 14, marginBottom: 10, borderRadius: 9, borderWidth: 1, borderColor: "#dce2dc", color: "#10231d" },
  confirm: { height: 52, borderRadius: 10, alignItems: "center", justifyContent: "center", marginTop: 8 },
  confirmText: { color: "#fff", fontSize: 14, fontWeight: "900" },
  cancel: { height: 44, alignItems: "center", justifyContent: "center" },
  cancelText: { color: "#65756f", fontSize: 13, fontWeight: "700" }
});
