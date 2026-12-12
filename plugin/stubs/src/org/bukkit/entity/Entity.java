package org.bukkit.entity;
import java.util.UUID;
public interface Entity extends org.bukkit.persistence.PersistentDataHolder, org.bukkit.command.CommandSender {
  void setCustomName(String n); void setCustomNameVisible(boolean b); void setGlowing(boolean b); void setInvulnerable(boolean b);
  void setSilent(boolean b); void setPersistent(boolean b); void remove(); org.bukkit.Location getLocation(); EntityType getType();
  void setGravity(boolean b); UUID getUniqueId(); org.bukkit.World getWorld(); }