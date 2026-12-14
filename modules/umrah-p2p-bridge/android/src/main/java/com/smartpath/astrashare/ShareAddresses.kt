package com.smartpath.astrashare

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.util.Collections

internal class ShareAddresses(private val connectivity: ConnectivityManager) {
    data class Binding(val networkInterface: String, val address: Inet4Address)

    private fun suitable(address: InetAddress): Boolean =
        address is Inet4Address && address.isSiteLocalAddress && !address.isLoopbackAddress && !address.isLinkLocalAddress

    fun current(): Set<Binding> {
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return emptySet()
        return Collections.list(interfaces).flatMap { iface ->
            if (iface.isUp && !iface.isLoopback && !iface.isPointToPoint) {
                Collections.list(iface.inetAddresses).filter(::suitable)
                    .map { Binding(iface.name, it as Inet4Address) }
            } else emptyList()
        }.toSet()
    }

    fun confirmedHotspot(before: Set<Binding>): Binding? {
        val routed = connectivity.allNetworks.mapNotNull { connectivity.getLinkProperties(it)?.interfaceName }.toSet()
        val apNames = Regex("(?:ap|softap|swlan)[0-9]+")
        return (current() - before).singleOrNull {
            apNames.matches(it.networkInterface) && it.networkInterface !in routed
        }
    }

    fun sameWifi(): Binding? = connectivity.allNetworks.mapNotNull { network ->
        val caps = connectivity.getNetworkCapabilities(network) ?: return@mapNotNull null
        if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return@mapNotNull null
        val properties = connectivity.getLinkProperties(network) ?: return@mapNotNull null
        val name = properties.interfaceName ?: return@mapNotNull null
        val ipv4 = properties.linkAddresses.map { it.address }.filter(::suitable).singleOrNull() ?: return@mapNotNull null
        Binding(name, ipv4 as Inet4Address)
    }.distinct().singleOrNull()?.takeIf { it in current() }

}
