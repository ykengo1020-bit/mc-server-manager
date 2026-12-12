package org.bukkit;
import java.util.*;
public interface World { org.bukkit.entity.Entity spawnEntity(Location l, org.bukkit.entity.EntityType t); List<org.bukkit.entity.Entity> getEntities(); String getName(); }